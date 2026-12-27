import { cellDigits, didYouMean } from "@derive-to/dashboards-core";
import { PALETTE } from "../scene/paint";
import { ChartInputError } from "./input-error";
import { type Kept, type KeptGiven, once, onceGiven } from "./remember";
import { byKey, otherLast, refuseTwins } from "./rows";
import type { Measure, Series, TimeTable, Value, ValueIn } from "./types";

// Every kind reads its data through here. NaN (a failed parse upstream) is treated as missing:
// its place is left empty. Any other number that is not finite is refused at its path, so it
// never reaches a scale or a path, nor reads as "no value".

/**
 * A path from where a value was given: the field as the caller wrote it, with a `#` for each
 * index, each replaced by the next index (`rows[#].value` and 3 is `rows[3].value`).
 */
const pathOf = (field: string, indices: readonly number[]) => {
	let next = 0;
	return field.replaceAll("#", () => String(indices[next++] ?? "#"));
};

// The one input check, at every public entry: what a JS caller (or a cast) sends that is not the
// shape a chart takes is refused here, with a `ChartInputError` naming the path to fix, before
// any of it is read. Values are checked as they are read (`drawable`), where their path is.
// Written here rather than in Zod, the input standard: the charts bundle no Zod (core's schemas
// are the server's), and `zod/mini` for these shapes alone measured 15 kB minified, 5.3 kB
// gzipped, more than three times this whole file (4.4 kB minified).

/** A check of one part of the input, at its path. */
type Check = (value: unknown, field: string) => void;

const at = (field: string, key: string | number) =>
	typeof key === "number" ? `${field}[${String(key)}]` : field === "" ? key : `${field}.${key}`;
const is =
	(test: (value: unknown) => boolean, what: string): Check =>
	(value, field) => {
		if (!test(value)) throw new ChartInputError(field, `Expected ${what}.`);
	};
const ANY: Check = () => {
	// Anything: a value is checked where it is read (`drawable`).
};
const PRESENT = is((v) => v !== undefined, "a number, decimal text, or null");
const FUNCTION = is((v) => typeof v === "function", "a function");
/** A field of a row of a list (`rows[3].label`, `points[0].group`): where a query's NULL group lands. */
const IN_ROW = /\]\.[^.[\]]+$/u;

/**
 * Why a value is not text, and the fix: a number or a bigint (a driver's id, a year) converted,
 * as a bigint value is; a row's name that is none (a query's NULL group) given one.
 */
function notText(value: unknown, field: string): string {
	if (typeof value === "number" || typeof value === "bigint")
		return "Expected text. Convert a number with String() before drawing.";
	if ((value === null || value === undefined) && IN_ROW.test(field))
		return `Expected text, not ${String(value)}. Give the group a name, for example with ?? "None".`;
	return "Expected text.";
}

/** Text, else refused with why and the fix (`notText`). */
const TEXT: Check = (value, field) => {
	if (typeof value !== "string") throw new ChartInputError(field, notText(value, field));
};
const NUMBER = is((v) => typeof v === "number", "a number");
const FLAG = is((v) => typeof v === "boolean", "true or false");
/** A picture is drawn a pixel column at a time: one past this is no screen's, and no page's. */
const LARGEST = 100_000;
const SIZE = is(
	(v) => typeof v === "number" && v > 0 && v <= LARGEST,
	`a size in pixels above zero and at most ${String(LARGEST)}`,
);
const oneOf = (...values: readonly string[]) =>
	is((v) => typeof v === "string" && values.includes(v), values.join(", "));
const listOf =
	(item: Check): Check =>
	(value, field) => {
		if (!Array.isArray(value)) throw new ChartInputError(field, "Expected a list.");
		// A list of values is checked value by value as it is read (`drawable`), not here.
		if (item !== ANY) for (const [i, one] of value.entries()) item(one, at(field, i));
	};
/** Whether a value is an object of named fields: not a list, not null. */
const isObject = (value: unknown): value is object =>
	typeof value === "object" && value !== null && !Array.isArray(value);
const shape =
	(needs: Record<string, Check>, may: Record<string, Check> = {}): Check =>
	(value, field) => {
		if (!isObject(value)) throw new ChartInputError(field, "Expected an object.");
		for (const [key, check] of Object.entries(needs))
			check(Reflect.get(value, key), at(field, key));
		for (const [key, check] of Object.entries(may)) {
			const one: unknown = Reflect.get(value, key);
			if (one !== undefined) check(one, at(field, key));
		}
	};

/** A name a path may write after a dot: a key that is anything else is written as JSON in brackets. */
const NAME = /^[A-Za-z_$][\w$]*$/u;

/** The path to a key as a caller writes it: `rows[0].colour`, or `rows[0]["a key"]` (`[""]` for none). */
const keyAt = (field: string, key: string) =>
	NAME.test(key) ? at(field, key) : `${field}[${JSON.stringify(key)}]`;

/**
 * Refuses a key an object has that is not one of `known`, at its path, with the key it most
 * likely meant (core's `didYouMean`, as the server says it): from JavaScript a misspelt key would
 * otherwise be read as no key at all, and what it held dropped in silence.
 */
function refuseUnknown(given: object, field: string, known: readonly string[]): void {
	const unknown = Object.keys(given).find((key) => !known.includes(key));
	if (unknown !== undefined)
		throw new ChartInputError(
			keyAt(field, unknown),
			`Unknown key "${unknown}".${didYouMean(unknown, known)} The keys here are ${known.join(", ")}.`,
		);
}

/**
 * An object of the keys it names and no other (`shape`, and `refuseUnknown` first, so a key
 * misspelt is named before the key it was meant for is missed). The newer kinds read their data
 * so: a node's `name` for its `label`, or a stack's `colour`, is refused, never dropped.
 */
const closed = (needs: Record<string, Check>, may: Record<string, Check> = {}): Check => {
	const check = shape(needs, may);
	const known = [...Object.keys(needs), ...Object.keys(may)];
	return (value, field) => {
		if (isObject(value)) refuseUnknown(value, field, known);
		check(value, field);
	};
};

/**
 * What the root of an input is named, and the shape it is said to want when it is not an
 * object (`wanted`), with how to make it from what was likely given (`hint`).
 */
type Root = { name: string; wanted?: string; hint?: string };

/** A check at the root of an input, an object there named by what it is (a list names itself). */
const rooted =
	(check: Check, root: Root): Check =>
	(value, field) => {
		if (field === "" && !isObject(value)) {
			const hint = root.hint === undefined ? "" : ` ${root.hint}`;
			throw new ChartInputError(root.name, `Expected ${root.wanted ?? "an object"}.${hint}`);
		}
		check(value, field);
	};

/** A check of a value that may be left out: none passes, anything else is checked. */
const maybe =
	(check: Check): Check =>
	(value, field) => {
		if (value !== undefined) check(value, field);
	};

const TINT = { slot: NUMBER, color: TEXT, other: FLAG };
/**
 * A palette place as the newer kinds take it: a whole number from the first place to the last.
 * The older kinds take any number and go round the palette; these refuse what would go round,
 * a place given as text (from a JSON config) and a place between two, as each would draw a
 * colour the host did not ask for, and say nothing.
 */
const SLOT = is(
	(v) => typeof v === "number" && Number.isInteger(v) && v >= 0 && v < PALETTE,
	`a whole number from 0 to ${String(PALETTE - 1)}, a place in the palette`,
);
// A named thing's own text for its value, when the host writes it its own way.
const NAMED = shape({ label: TEXT }, { key: TEXT, text: TEXT, ...TINT });
/** A value, checked where it is read (`drawable`), named so a data key it is not is refused. */
const VALUE = { value: ANY };
/** A part of a whole, which takes its palette place as the newer kinds do (`SLOT`). */
const PART = closed({ label: TEXT }, { key: TEXT, ...VALUE, text: TEXT, ...TINT, slot: SLOT });
/**
 * A treemap's cell. Its cells wear one hue (the options' `slot`), so a row's own palette place
 * or colour is taken and not drawn: rows read for a parts chart (`answerRows`) draw as they are.
 */
const CELL = closed({ label: TEXT }, { key: TEXT, ...VALUE, text: TEXT, ...TINT });
/** A stack's row (a bar), and a part every row is split into, which takes a palette place. */
const STACK_ROW = closed({ label: TEXT }, { key: TEXT, other: FLAG });
const STACK_PART = closed({ label: TEXT }, { key: TEXT, ...TINT, slot: SLOT });
/** A swarm's point: where it lies, the row of its group (which may be past the palette's places), and the size its dot shows. */
const SWARM_POINT = closed(
	{ label: TEXT },
	{ key: TEXT, ...VALUE, group: TEXT, size: ANY, slot: NUMBER },
);
/** How wide a text is drawn, which a chart lays out by. */
const MEASURER = is(
	(v) => typeof v === "function",
	"a function that measures text, such as tableMeasure",
);
const MEASURE_SHAPE = shape(
	{ label: TEXT, tick: FUNCTION, text: FUNCTION },
	{
		whole: FLAG,
		additive: FLAG,
		share: FLAG,
		points: FUNCTION,
		better: oneOf("up", "down"),
		unit: TEXT,
		// How decimal text is written with every digit: called wherever a value came as text.
		exact: FUNCTION,
	},
);
/** How values read: what `measure("Sessions")` makes, named so when something else is given. */
const MEASURE: Check = (value, field) => {
	if (!isObject(value))
		throw new ChartInputError(field, 'Expected a measure, such as measure("Sessions").');
	MEASURE_SHAPE(value, field);
};
const LEVELS = listOf(shape({ value: NUMBER, label: TEXT }));
/**
 * Levels on a chart's one value axis, as every kind but the scatter takes its `references`: a
 * list. A scatter's two axes given instead are refused by what they are, or they would be read
 * as a list and fail deep inside.
 */
const ONE_AXIS: Check = (value, field) => {
	if (isObject(value))
		throw new ChartInputError(
			field,
			"Expected a list of levels, each { value, label }: this chart has one value axis. Levels on two axes, { x, y }, are a scatter's.",
		);
	LEVELS(value, field);
};
/** A scatter's levels, on either of its two axes: a list alone is refused, as no axis is named. */
const TWO_AXES: Check = (value, field) => {
	if (Array.isArray(value))
		throw new ChartInputError(
			field,
			"Expected { x, y }, each a list of levels { value, label }: a scatter has two axes.",
		);
	shape({}, { x: LEVELS, y: LEVELS })(value, field);
};
const TIME = shape({
	grain: oneOf("minute", "hour", "day", "week", "month", "quarter", "year"),
	buckets: listOf(shape({ label: TEXT, from: NUMBER, to: NUMBER })),
});

const TABLE = shape({
	x: TIME,
	series: listOf(
		shape(
			{ key: TEXT, label: TEXT, values: listOf(ANY), measure: MEASURE },
			{ previous: listOf(ANY), whole: TEXT, ...TINT },
		),
	),
});

/** What every public entry takes, by what it is given: rows, steps, points, values, a table, a grid, a stack or a flow. */
const SHAPES = {
	rows: listOf(NAMED),
	intervals: listOf(
		closed(
			{ label: TEXT, value: PRESENT, low: PRESENT, high: PRESENT },
			{ key: TEXT, other: FLAG },
		),
	),
	steps: listOf(NAMED),
	// A point of a scatter or a swarm may name its group, which is text, as the address of a
	// scatter point's picture is.
	points: listOf(shape({ label: TEXT }, { key: TEXT, group: TEXT, image: TEXT, ...TINT })),
	values: listOf(ANY),
	table: rooted(TABLE, { name: "table" }),
	// A stat's course, which it may be given none of.
	course: maybe(rooted(TABLE, { name: "course" })),
	grid: rooted(
		shape({ rows: listOf(NAMED), columns: listOf(NAMED), values: listOf(listOf(ANY)) }),
		{ name: "grid" },
	),
	// The five newer kinds take no key they do not read (`closed`): one misspelt is refused.
	// The parts of a whole, which take their palette places as the newer kinds do.
	parts: listOf(PART),
	cells: listOf(CELL),
	// A stack's rows and parts are named things, and `values[row][part]` a list a row, as a grid's.
	stack: rooted(
		closed(
			{ rows: listOf(STACK_ROW), parts: listOf(STACK_PART), values: listOf(listOf(ANY)) },
			{ texts: listOf(listOf(maybe(TEXT))) },
		),
		{
			name: "data",
			wanted: "an object { rows, parts, values }",
			hint: "For long rows of a row, a part and a value each, as a query returns them, make it with stackOf(rows).",
		},
	),
	// A query's rows a stack is made from (`stackOf`): each names its row and its part.
	pairs: listOf(closed({ row: TEXT, part: TEXT }, { ...VALUE, text: TEXT })),
	// A flow's links name their two ends by key; its nodes name a key each, and the outcome it is.
	flow: rooted(
		closed(
			{ links: listOf(closed({ from: TEXT, to: TEXT }, VALUE)) },
			{
				// A node may be listed only for its outcome: it is then named by its key.
				nodes: listOf(
					closed({ key: TEXT }, { label: TEXT, tone: oneOf("good", "bad", "neutral") }),
				),
			},
		),
		{
			name: "data",
			wanted: "an object { links, nodes? }",
			hint: "For a list of links, pass { links }.",
		},
	),
	swarm: listOf(SWARM_POINT),
	// A chord's and a loom's links name their two ends by key, as a flow's do; its nodes name a
	// key each, and the colour each asks for, its palette place as the newer kinds take one.
	chord: rooted(
		closed(
			{ links: listOf(closed({ from: TEXT, to: TEXT }, VALUE)) },
			{ nodes: listOf(closed({ key: TEXT }, { label: TEXT, ...TINT, slot: SLOT })) },
		),
		{
			name: "data",
			wanted: "an object { links, nodes? }",
			hint: "For a list of links, pass { links }.",
		},
	),
	// A progress ring's one value and its goal, each checked where it is read.
	progress: rooted(closed({}, { ...VALUE, goal: ANY }), {
		name: "data",
		wanted: "an object { value, goal }",
	}),
} satisfies Record<string, Check>;

/**
 * Where a chart is drawn, at its own path (`env.width`, `env.measure`): named apart from the
 * options, whose `measure` is how values read, where this one is how wide a text is drawn.
 */
const ENV = shape({ width: SIZE, height: SIZE, measure: MEASURER });

/** The options every kind may take, checked when given. */
const OPTIONS: Record<string, Check> = {
	title: TEXT,
	subtitle: TEXT,
	source: TEXT,
	fromLabel: TEXT,
	toLabel: TEXT,
	againstLabel: TEXT,
	rowTitle: TEXT,
	columnTitle: TEXT,
	sizeTitle: TEXT,
	// What a swarm's points are, counted many ("accounts"), in the host's language.
	unit: TEXT,
	measure: MEASURE,
	x: MEASURE,
	y: MEASURE,
	size: MEASURE,
	focus: listOf(TEXT),
	sort: oneOf("value", "given", "change"),
	branches: FLAG,
	partial: oneOf("faint", "striped"),
	partialColor: TEXT,
	valueLabels: oneOf("auto", "none"),
	arrange: oneOf("stacked", "grouped", "share"),
	curve: oneOf("straight", "smooth", "step"),
	naming: oneOf("end", "legend", "none"),
	// Levels on one axis; a scatter's are on either of two (`axes`).
	references: ONE_AXIS,
	events: listOf(shape({ at: NUMBER, label: TEXT })),
	// What a scatter's four corners are called (no key but the four), and whether each of its
	// groups has a small panel of its own.
	corners: closed({}, { topLeft: TEXT, topRight: TEXT, bottomLeft: TEXT, bottomRight: TEXT }),
	panels: FLAG,
	// An interval chart's name for its span, and the one line its intervals are judged by.
	intervalLabel: TEXT,
	reference: shape({ value: NUMBER, label: TEXT }),
	// The level marks are read around: one value and its name, as a reference is given.
	around: shape({ value: NUMBER, label: TEXT }),
	// Whether each ranked bar's own mark is a goal: a band runs to it and the gap is judged.
	goal: FLAG,
	// The series a line chart fills between, by key.
	between: listOf(TEXT),
	// Whether a line runs on over the buckets it has no value in.
	joinGaps: FLAG,
	// Whether a column chart's one series is shaded by its value.
	shade: FLAG,
	// How a number of points is written, as a function: anything else would be called when a
	// row's points are written, and fail there with no path.
	points: FUNCTION,
};

/** Every key of an options type, each once: a key the type gains that this lacks does not compile. */
// oxlint-disable-next-line typescript/no-unnecessary-type-parameters -- `T` is named by the caller, never inferred: it is the type whose keys are listed
export const keysOf = <T>(all: { readonly [K in keyof T]-?: true }): readonly string[] =>
	Object.keys(all);

/** The keys of what a chart says of itself (`Header`) and of the marks on a time axis (`TimeNotes`). */
export const HEADER = { title: true, subtitle: true, source: true } as const;
export const NOTES = { references: true, events: true } as const;

/**
 * Refuses a key an options object has that its entry does not take, by name, with the key it
 * most likely meant (core's `didYouMean`, as the server says it): from JavaScript a misspelt
 * `fokus` would otherwise be read as no option at all.
 */
export function knownKeys(given: unknown, known: readonly string[]): void {
	if (typeof given === "object" && given !== null) refuseUnknown(given, "options", known);
}

/**
 * Refuses a focus key that names nothing given, with the keys there are (the first `most`, then
 * how many more): a misspelt key would grey every mark and say nothing of it. Another option
 * that names things by key (`field`: a line chart's `between`) is refused the same way, at its own path.
 */
export function refuseUnknownKeys(
	focus: readonly string[] | undefined,
	known: { keys: ReadonlySet<string>; what: string; most?: number; field?: string },
): void {
	const unknown = (focus ?? []).findIndex((key) => !known.keys.has(key));
	if (unknown < 0) return;
	const { keys } = known;
	const most = known.most ?? keys.size;
	const some = [...keys].slice(0, most).join(", ");
	const more = keys.size > most ? `, and ${String(keys.size - most)} more` : "";
	const path = `${known.field ?? "focus"}[${String(unknown)}]`;
	throw new ChartInputError(path, `Expected ${known.what}: ${some}${more}.`);
}

/** Whether data checked was given at all: a stat may be given no course. */
export const isGiven = <T>(checked: Checked<T | undefined>): checked is Checked<T> =>
	checked.data !== undefined;

/** The shapes data is checked as, by what an entry is given. */
type Shape = keyof typeof SHAPES;

/**
 * Data a kind was given, checked as a shape: the very same while the data holds what it held,
 * and a new one once it was changed in place since. What a kind reads of its data is kept by
 * this (`once`), so a draw walks the data once to see it is unchanged, never again for itself.
 */
export type Checked<T> = { readonly data: T; readonly as: Shape };

/**
 * The data each kind was given, seen once a draw (`onceGiven`), with the shapes it was checked as
 * since it last changed: a chart drawn again for a new size does not check it again, unless it
 * was changed in place since.
 */
const CHECKED: KeptGiven<object, Map<Shape, Checked<unknown>>> = new WeakMap();

/** Checks the data's shape, once a list or table for each shape while it holds what it held. */
function checkData<T>(given: { what: Shape; data: T }, root: string): Checked<T> {
	const { what, data } = given;
	const checked = { data, as: what };
	if (typeof data !== "object" || data === null) {
		SHAPES[what](data, root);
		return checked;
	}
	const shapes = onceGiven(CHECKED, data, [], () => new Map<Shape, Checked<unknown>>());
	const known = shapes.get(what);
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- kept under its own data, so it holds that very data
	if (known !== undefined) return known as Checked<T>;
	SHAPES[what](data, root);
	shapes.set(what, checked);
	return checked;
}

/** The rows a stack is made from (`stackOf`) checked, at `rows`: a list, each naming its row and its part in text. */
export const checkPairs = (rows: unknown) => {
	checkData({ what: "pairs", data: rows }, "rows");
};

/** Where the paths of what an entry is given start: none for a whole object, the rows for the parts of a whole. */
function rootOf(what: Shape): string {
	if (what === "parts" || what === "cells" || what === "intervals") return "rows";
	if (what === "swarm") return "points";
	// A chord's or a loom's links and a progress ring's value are given whole, as a flow is.
	if (what === "chord" || what === "progress") return "";
	return ["table", "course", "grid", "stack", "flow"].includes(what) ? "" : what;
}

/**
 * The input of a public entry checked: what it is given (by the name it is given under, which is
 * the root of its paths: `rows[2].label`, or for a table `x.grain`), the options (measures named
 * by their own field: `measure.tick`; only the keys the entry takes, `known`, and those it
 * `needs`; an option whose values the entry takes fewer of than every kind does, by the values
 * it takes, `choices`), and where it is drawn (`width`). The data checked (`Checked`), the very
 * same while it holds what it held: what the entry reads of it is kept by that.
 */
export function checkInput<T>(
	given: { what: Shape; data: T },
	options: unknown,
	env: unknown,
	keys: {
		known: readonly string[];
		needs?: readonly string[];
		choices?: Readonly<Record<string, readonly string[]>>;
		/** Whether the entry's own palette place (`slot`) is checked as the newer kinds check one (`SLOT`). */
		slot?: boolean;
		/** Options the entry takes as true or false where another kind takes words of the same name: a swarm's `curve`. */
		flags?: readonly string[];
		/** Whether the entry's `references` are on two axes, `{ x, y }`, as a scatter's are, not a list. */
		axes?: boolean;
	},
): Checked<T> {
	const checked = checkData(given, rootOf(given.what));
	const needed = (keys.needs ?? []).map((field): [string, Check] => [
		field,
		OPTIONS[field] ?? MEASURE,
	]);
	const own = Object.entries(keys.choices ?? {}).map(([field, values]): [string, Check] => [
		field,
		oneOf(...values),
	]);
	const known = {
		...OPTIONS,
		...Object.fromEntries(own),
		...(keys.slot === true ? { slot: SLOT } : {}),
		...Object.fromEntries((keys.flags ?? []).map((field): [string, Check] => [field, FLAG])),
		...(keys.axes === true ? { references: TWO_AXES } : {}),
	};
	rooted(shape(Object.fromEntries(needed), known), { name: "options" })(options, "");
	knownKeys(options, keys.known);
	ENV(env, "env");
	return checked;
}

/** A picture's size checked before it is written: SVG of no size, or of NaN, is not a picture. */
export function checkSize(scene: unknown): void {
	rooted(shape({ width: SIZE, height: SIZE }), { name: "scene" })(scene, "");
}

/** A number worked out from drawn values when it can be drawn, else none: a quotient may be infinite. */
export const finiteOrNone = (value: number): Value => (Number.isFinite(value) ? value : null);

/**
 * Decimal text as a driver sends a numeric ("412", "31900.50"): its plain digits, by core's one
 * reader of them, as the dashboards read a driver's text; none for a number or other text.
 */
export const digitsOf = (value: unknown) =>
	typeof value === "string" ? cellDigits(value) : undefined;

/** Why a value that is not a finite number is refused, by what it is. */
const refusal = (value: unknown) =>
	typeof value === "number"
		? "Expected a finite number or null."
		: typeof value === "bigint"
			? "Expected a number or null. Convert a bigint with Number() before drawing."
			: "Expected a number, decimal text such as 12.50, or null.";

/**
 * A value as given: none for null, undefined or NaN (a failed parse upstream); decimal text (a
 * driver's numeric) as its number. Anything else that is not a finite number (other text, an
 * infinity) is refused with a `ChartInputError` whose `field` is the value's own path, so the
 * caller can find it (`series[1].values[0]`): `field` names where it was given, a `#` for each
 * index, and the path is written only when a value is refused, never for the millions that are
 * fine.
 */
export function drawable(value: unknown, field: string, i = -1, j = -1): Value {
	if (value === null || value === undefined || Number.isNaN(value)) return null;
	const digits = digitsOf(value);
	const number = digits === undefined ? value : Number(digits);
	if (typeof number !== "number" || !Number.isFinite(number))
		throw new ChartInputError(pathOf(field, [i, j]), refusal(value));
	return number;
}

/**
 * A value's own text when it was given as decimal text: every digit, by its measure's `exact`
 * (core's writer, as a dashboard tile writes an exact cell); none for a number, which its
 * measure writes.
 */
export function writtenOf(value: unknown, reads: Pick<Measure, "exact">): string | undefined {
	const digits = digitsOf(value);
	return digits === undefined ? undefined : reads.exact?.(digits);
}

const SOURCE_DIGITS = Symbol("source digits");
type WithDigits = { [SOURCE_DIGITS]?: readonly (string | undefined)[] };

/** A decimal's original digits, retained when a time series is cleaned or made from host rows. */
export const seriesDigits = (series: Series & WithDigits, index: number) =>
	series[SOURCE_DIGITS]?.[index];

/**
 * Values as given, each drawn by `read` (which knows its path); when some were given as decimal
 * text, their texts too, each written with every digit, a host's own text for a place first.
 */
export function readValues(
	given: readonly unknown[],
	read: (value: unknown, i: number) => Value,
	how: { measure: Pick<Measure, "exact">; texts?: readonly (string | undefined)[] | undefined },
): Pick<Series, "values" | "texts"> & WithDigits {
	const values = given.map((value, i) => read(value, i));
	if (!given.some((value) => typeof value === "string")) return { values };
	return {
		values,
		[SOURCE_DIGITS]: given.map((value) => digitsOf(value)),
		texts: given.map((value, i) => how.texts?.[i] ?? writtenOf(value, how.measure)),
	};
}

/** A series has one value per bucket, `null` where there is none, so every value has its place. */
function cleanSeries(series: Series<ValueIn>, index: number, buckets: number): Series {
	const { previous, ...rest } = series;
	for (const field of ["values", "previous"] as const) {
		const length = series[field]?.length ?? buckets;
		if (length !== buckets)
			throw new ChartInputError(
				`series[${String(index)}].${field}`,
				`Series "${series.key}" has ${String(length)} values for ${String(buckets)} time buckets.`,
			);
	}
	return {
		...rest,
		...readValues(series.values, (value, i) => drawable(value, "series[#].values[#]", index, i), {
			measure: series.measure,
			texts: series.texts,
		}),
		...(previous === undefined
			? {}
			: {
					previous: previous.map((value, i) => drawable(value, "series[#].previous[#]", index, i)),
				}),
	};
}

/**
 * Each table cleaned once while it holds what it held, by the table as checked (`Checked`): a
 * chart drawn again for a new size (a resize) does not clean it again, and one changed in place
 * is checked anew, so cleaned again.
 */
const CLEANED: Kept<Checked<TimeTable<ValueIn>>, TimeTable> = new WeakMap();
/** The tables cleaning made: clean already, and never changed. */
const MADE = new WeakSet<object>();

/** Whether a table is one cleaning made. */
const isMade = (table: TimeTable<ValueIn>): table is TimeTable => MADE.has(table);

/**
 * Each bucket must cover a finite interval and follow the previous one. Calendar gaps are valid.
 * A table is cleaned once as checked, and again when it was changed in place since.
 */
export function cleanTable(checked: Checked<TimeTable<ValueIn>>): TimeTable {
	const { data } = checked;
	if (isMade(data)) return data;
	const cleaned = once(CLEANED, checked, [], () => cleanedOf(data));
	MADE.add(cleaned);
	return cleaned;
}

/** A table no chart has checked, checked as a table and cleaned (`cleanTable`): one cleaning made is clean already. */
export const cleanGiven = (table: TimeTable<ValueIn>): TimeTable =>
	isMade(table) ? table : cleanTable(checkData({ what: "table", data: table }, rootOf("table")));

/** The table cleaned. */
function cleanedOf(table: TimeTable<ValueIn>): TimeTable {
	let end = -Infinity;
	for (const [i, bucket] of table.x.buckets.entries()) {
		if (
			!Number.isFinite(bucket.from) ||
			!Number.isFinite(bucket.to) ||
			bucket.from < end ||
			bucket.to <= bucket.from
		)
			throw new ChartInputError(
				`x.buckets[${String(i)}]`,
				"Expected a non-overlapping time interval in chronological order.",
			);
		end = bucket.to;
	}
	// A series is found by its key (a focus, a hover, a colour): two with one key are refused.
	refuseTwins(table.series, byKey("series", "series"));
	return {
		x: table.x,
		series: table.series.map((s, index) => cleanSeries(s, index, table.x.buckets.length)),
	};
}

/**
 * A range a host asks for, its lower end first whichever way round it was given, when both its
 * ends are finite; none otherwise, as for any number that is not finite. Every kind that takes
 * a range (a grid's shading, a histogram's highlight) reads it here.
 */
export function finiteRange(
	range: readonly [number, number] | undefined,
): readonly [number, number] | undefined {
	if (range?.every((end) => Number.isFinite(end)) !== true) return undefined;
	return range[0] <= range[1] ? range : [range[1], range[0]];
}

/**
 * A table cleaned for a chart of one panel per series: Other, the rest of the whole, is put
 * last wherever a host gave it, as every chart draws it last.
 */
export function panelTable(checked: Checked<TimeTable<ValueIn>>): TimeTable {
	const cleaned = cleanTable(checked);
	return { ...cleaned, series: otherLast(cleaned.series) };
}
