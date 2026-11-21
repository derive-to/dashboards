import { ChartInputError } from "./input-error";
import { otherLast } from "./rows";
import type { Series, TimeTable, Value } from "./types";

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
const FUNCTION = is((v) => typeof v === "function", "a function");
const TEXT = is((v) => typeof v === "string", "text");
const NUMBER = is((v) => typeof v === "number", "a number");
const FLAG = is((v) => typeof v === "boolean", "true or false");
/** A picture is drawn a pixel column at a time: one past this is no screen's, and no page's. */
const LARGEST = 100_000;
const SIZE = is(
	(v) => typeof v === "number" && v > 0 && v <= LARGEST,
	`a size in pixels above zero and at most ${String(LARGEST)}`,
);
const oneOf = (...values: readonly string[]) =>
	is((v) => values.includes(String(v)), values.join(", "));
const listOf =
	(item: Check): Check =>
	(value, field) => {
		if (!Array.isArray(value)) throw new ChartInputError(field, "Expected a list.");
		// A list of values is checked value by value as it is read (`drawable`), not here.
		if (item !== ANY) for (const [i, one] of value.entries()) item(one, at(field, i));
	};
const shape =
	(needs: Record<string, Check>, may: Record<string, Check> = {}): Check =>
	(value, field) => {
		if (typeof value !== "object" || value === null || Array.isArray(value))
			throw new ChartInputError(field, "Expected an object.");
		for (const [key, check] of Object.entries(needs))
			check(Reflect.get(value, key), at(field, key));
		for (const [key, check] of Object.entries(may)) {
			const one: unknown = Reflect.get(value, key);
			if (one !== undefined) check(one, at(field, key));
		}
	};

/** A check at the root of an input, an object there named by what it is (a list names itself). */
const rooted =
	(check: Check, name: string): Check =>
	(value, field) => {
		if (field === "" && (typeof value !== "object" || value === null || Array.isArray(value)))
			throw new ChartInputError(name, "Expected an object.");
		check(value, field);
	};

const TINT = { slot: NUMBER, color: TEXT, other: FLAG };
const NAMED = shape({ label: TEXT }, { key: TEXT, ...TINT });
const MEASURE = shape(
	{ label: TEXT, tick: FUNCTION, text: FUNCTION },
	{ whole: FLAG, additive: FLAG, share: FLAG, better: oneOf("up", "down") },
);
const LEVELS = listOf(shape({ value: NUMBER, label: TEXT }));
const TIME = shape({
	grain: oneOf("hour", "day", "week", "month", "quarter", "year"),
	buckets: listOf(shape({ label: TEXT, from: NUMBER, to: NUMBER })),
});

const TABLE = shape({
	x: TIME,
	series: listOf(
		shape(
			{ key: TEXT, label: TEXT, values: listOf(ANY), measure: MEASURE },
			{ previous: listOf(ANY), ...TINT },
		),
	),
});

/** What every public entry takes, by what it is given: rows, steps, points, values, a table or a grid. */
const SHAPES = {
	rows: listOf(NAMED),
	steps: listOf(NAMED),
	points: listOf(NAMED),
	values: listOf(ANY),
	table: rooted(TABLE, "table"),
	// A stat's course, which it may be given none of.
	course: (value, field) => {
		if (value !== undefined) rooted(TABLE, "course")(value, field);
	},
	grid: rooted(
		shape({ rows: listOf(NAMED), columns: listOf(NAMED), values: listOf(listOf(ANY)) }),
		"grid",
	),
} satisfies Record<string, Check>;

/** The options every kind may take, checked when given. */
const OPTIONS: Record<string, Check> = {
	title: TEXT,
	subtitle: TEXT,
	source: TEXT,
	fromLabel: TEXT,
	toLabel: TEXT,
	againstLabel: TEXT,
	rowTitle: TEXT,
	sizeTitle: TEXT,
	measure: MEASURE,
	x: MEASURE,
	y: MEASURE,
	size: MEASURE,
	focus: listOf(TEXT),
	sort: oneOf("value", "given", "change"),
	arrange: oneOf("stacked", "grouped", "share"),
	curve: oneOf("straight", "smooth", "step"),
	naming: oneOf("end", "legend", "none"),
	// A scatter's levels are on either axis.
	references: (v, f) => {
		(Array.isArray(v) ? LEVELS : shape({}, { x: LEVELS, y: LEVELS }))(v, f);
	},
	events: listOf(shape({ at: NUMBER, label: TEXT })),
};

/**
 * The input of a public entry checked: what it is given (by the name it is given under, which is
 * the root of its paths: `rows[2].label`, or for a table `x.grain`), the options (measures named
 * by their own field: `measure.tick`), and where it is drawn (`width`).
 */
export function checkInput(
	given: { what: keyof typeof SHAPES; data: unknown },
	options: unknown,
	env: unknown,
	needs: readonly string[] = [],
): void {
	const root = ["table", "course", "grid"].includes(given.what) ? "" : given.what;
	SHAPES[given.what](given.data, root);
	const needed = Object.fromEntries(needs.map((field) => [field, OPTIONS[field] ?? MEASURE]));
	rooted(shape(needed, OPTIONS), "options")(options, "");
	rooted(shape({ width: SIZE, height: SIZE, measure: FUNCTION }), "env")(env, "");
}

/** A picture's size checked before it is written: SVG of no size, or of NaN, is not a picture. */
export function checkSize(scene: unknown): void {
	rooted(shape({ width: SIZE, height: SIZE }), "scene")(scene, "");
}

/** A number worked out from drawn values when it can be drawn, else none: a quotient may be infinite. */
export const finiteOrNone = (value: number): Value => (Number.isFinite(value) ? value : null);

/**
 * A value as given: none for null, undefined or NaN (a failed parse upstream). Anything else
 * that is not a finite number (a database string, an infinity) is refused with a
 * `ChartInputError` whose `field` is the value's own path, so the caller can find it
 * (`series[1].values[0]`): `field` names where it was given, a `#` for each index, and the path
 * is written only when a value is refused, never for the millions that are fine.
 */
export function drawable(value: unknown, field: string, i = -1, j = -1): Value {
	if (value === null || value === undefined || Number.isNaN(value)) return null;
	if (typeof value !== "number" || !Number.isFinite(value))
		throw new ChartInputError(
			pathOf(field, [i, j]),
			typeof value === "number"
				? "Expected a finite number or null."
				: `Expected a number or null. Convert ${typeof value === "bigint" ? "a bigint with Number()" : "database strings"} before drawing.`,
		);
	return value;
}

/** A series has one value per bucket, `null` where there is none, so every value has its place. */
function cleanSeries(series: Series, index: number, buckets: number): Series {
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
		values: series.values.map((value, i) => drawable(value, "series[#].values[#]", index, i)),
		...(previous === undefined
			? {}
			: {
					previous: previous.map((value, i) => drawable(value, "series[#].previous[#]", index, i)),
				}),
	};
}

/** Each table cleaned once: a chart drawn again for a new size (a resize) reads it again as it was. */
const CLEANED = new WeakMap<TimeTable, TimeTable>();

/**
 * Each bucket must cover a finite interval and follow the previous one. Calendar gaps are valid.
 * A table is read as it was given, once: new data is a new table.
 */
export function cleanTable(table: TimeTable): TimeTable {
	const known = CLEANED.get(table);
	if (known !== undefined) return known;
	const cleaned = cleanedOf(table);
	CLEANED.set(table, cleaned);
	CLEANED.set(cleaned, cleaned);
	return cleaned;
}

/** The table cleaned. */
function cleanedOf(table: TimeTable): TimeTable {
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
export function panelTable(table: TimeTable): TimeTable {
	const cleaned = cleanTable(table);
	return { ...cleaned, series: otherLast(cleaned.series) };
}
