import { PLACES_MOST } from "../format/number";
import { didYouMean } from "../model/validate/fields";
import { linkWhereIssues } from "../query/drill/links";
import type { Issue } from "../types/primitives";
import { COLUMN_LEAST, COLUMN_MOST, type ColumnSetting, isColumnSetting } from "./columns";

// What each kind of widget the library draws reads from `display`, typed. In a document
// `display` stays a loose bag: a host's own renderer keeps its own options there, and an option
// a newer release wrote survives a round trip. This table says which options the built-in
// kinds take and of what type, so the builder and an agent know what can be set, a wrong one is
// refused when an edit sets it, and a renderer reads a typed value. It is plain data, checked
// here without the schema library, so the reducer and a browser read it too.

/** The types an option may have. */
export type OptionType =
	| "boolean"
	| "text"
	| "zone"
	| "link"
	| "texts"
	| "fit"
	| "places"
	| "colors"
	| "comparisons"
	| "columns";

/** The first field groups the selected row; the second optionally groups its children. */
type DistinctPair<First extends string, All extends string = First> = First extends unknown
	? readonly [First, Exclude<All, First>]
	: never;

export type ComparisonFields<Field extends string = string> =
	| readonly [Field]
	| (string extends Field ? readonly [Field, Field] : DistinctPair<Field>);

type ValueOf<T, Field extends string = string> = T extends "comparisons"
	? Readonly<Record<string, ComparisonFields<Field>>>
	: T extends "fit"
		? "line" | "smooth"
		: T extends "boolean"
			? boolean
			: T extends "places"
				? number
				: T extends "text" | "zone" | "link"
					? string
					: T extends "texts"
						? readonly string[]
						: T extends "columns"
							? Readonly<Record<string, ColumnSetting>>
							: Readonly<Record<string, string>>;

/** Options every widget takes. */
const SHARED = {
	keepDateRange: "boolean",
	keepFilters: "boolean",
	empty: "text",
	calendarTimezone: "zone",
	compareQueries: "texts",
} as const;
const CHART = { ...SHARED, colors: "colors" } as const;

/** The names of the options every widget takes, a host's own kind's too. */
export const SHARED_OPTIONS: readonly string[] = Object.keys(SHARED);

/** The options of each kind of widget the library draws, and each option's type. */
export const DISPLAY_OPTIONS = {
	number: {
		...SHARED,
		value: "text",
		secondary: "text",
		target: "text",
		changePlaces: "places",
		full: "boolean",
		colors: "colors",
	},
	table: {
		...SHARED,
		bars: "texts",
		heat: "texts",
		dots: "texts",
		parts: "texts",
		trend: "texts",
		change: "texts",
		compact: "boolean",
		comparisons: "comparisons",
		columnSettings: "columns",
		columnOrder: "texts",
		full: "boolean",
	},
	list: {
		...SHARED,
		title: "text",
		subtitle: "texts",
		avatar: "text",
		meta: "text",
		href: "link",
		records: "boolean",
	},
	line: {
		...CHART,
		around: "text",
		between: "texts",
		fromZero: "boolean",
		joinGaps: "boolean",
	},
	bar: {
		...CHART,
		against: "text",
		goal: "boolean",
		around: "text",
		namesInside: "boolean",
		shade: "boolean",
		striped: "boolean",
		valueLabels: "boolean",
	},
	area: { ...CHART, share: "boolean" },
	multiples: { ...CHART, ownScales: "boolean", columns: "boolean" },
	heatmap: SHARED,
	funnel: SHARED,
	parts: { ...CHART, namesUnder: "boolean" },
	density: SHARED,
	scatter: {
		...SHARED,
		fit: "fit",
		corners: "texts",
		panels: "boolean",
		image: "text",
		across: "text",
		up: "text",
	},
	slope: SHARED,
	interval: { ...SHARED, low: "text", high: "text", reference: "text", intervalLabel: "text" },
	calendar: SHARED,
	chord: SHARED,
	loom: { ...SHARED, fromLabel: "text", toLabel: "text" },
} as const satisfies Record<string, Record<string, OptionType>>;

/** What each option does, for the builder and for an agent reading a tool definition. */
export const DISPLAY_HELP: Readonly<Record<string, string>> = {
	keepDateRange: "Keep the widget's own date range over the viewer's and the dashboard's.",
	keepFilters: "Keep the widget's own filters: the viewer's filter picks do not narrow it.",
	empty: "What the tile says when its answer has no rows.",
	calendarTimezone:
		"The time zone the widget counts its days in, over the dashboard's and the viewer's: an IANA name.",
	compareQueries:
		"The names of the widget's other queries whose values are drawn beside main's, on one chart: each is read as main is, and its rows are joined to main's by their groups.",
	value:
		"The query entry a number tile shows large. Without it: a calc when the query has one, else its first value.",
	secondary:
		"A query entry a number tile shows as a second, smaller figure under the number, beside its label.",
	target:
		"The query entry a number tile's value fills toward, read from the same row (a goal, or a limit when lower is better): a ring beside the number shows how much is reached and a line under it reads \"72% of Goal 500\" with the entry's label; a value that does not add up gets the line alone, over or under.",
	changePlaces:
		'How many decimal places a number tile\'s change from the comparison period is written to, 0 to 6: "2.00%", or "2.00 pts" of a rate. Without it the change is written as any percent is.',
	full: "Write amounts in full: a number tile's large value, and a table's column of amounts that are all a thousand or more, are otherwise rounded to whole units.",
	bars: "Query entries drawn with a bar in each cell, as long as the value is beside the column's largest.",
	heat: "Query entries whose cells are shaded by their value, darker for more.",
	dots: "Query entries drawn as a dot on a scale their column shares, with a tick where the total row stands: how each row compares with all of them. For a rate or an average, which is no length.",
	parts:
		"Two query entries, one a part of the other (accepted, of shown): the whole's column draws a bar as long as its value beside the column's largest, with the part filled inside it.",
	change:
		"Query entries whose change from the comparison period is written after their value: which way, and how far (points for a rate, a percent of where it was for an amount). The query needs time.compare, and over time buckets time.whole too.",
	trend:
		"Query entries drawn with a small chart of their time buckets beside each row's value. The query needs a time grain and time.whole: the table then has one row for each group over the whole range, not one for each bucket.",
	comparisons:
		"For a value of the first grouping column, name the drill field for its comparison table and optionally the field to expand each group by.",
	compact: "Draw a table's rows closer together.",
	columnSettings:
		"How a table shows its columns, by query entry: label, width in pixels, hidden, and for numbers places and durationUnit. The query stays as it is.",
	columnOrder:
		"The query entries in the order a table shows their columns; groups stay before values.",
	records:
		"List the tile's records themselves, as its drill lists them, in place of its groups: the rows behind the answer, more on request, each opening as the host opens it.",
	colors: "A colour per series, by the series' label: any CSS colour.",
	against:
		"The query entry each bar is read against (a goal, the average of all): drawn as a tick on the bar, not as a bar of its own.",
	share: "Draw each band of an area chart as its share of the whole, the stack filling the plot.",
	ownScales:
		"Give each small chart its own value axis; without it they share one, so their heights compare.",
	namesUnder:
		"Name a parts tile's parts under its bar instead of over it: for a bar right below a headline, which names over it would crowd.",
	goal: "On a bar tile, read the entry named by against as each bar's goal: a band runs from the bar to it and the gap is written; it needs against.",
	around:
		"The query entry a bar or line tile is read around, whose value is the same in every row (a calc of a constant, or of the total): bars start at it, a lone line is shaded above and below it, and its label names the level.",
	namesInside:
		"Write each bar's name inside its bar, the rows packed closer; not with goal, and a bar that runs left keeps its name beside it.",
	striped: "Stripe incomplete columns over time.",
	valueLabels: "Show values above columns when one series leaves enough space for every label.",
	shade:
		"Shade each column over time by how far its value is from zero; it needs one series over time.",
	between:
		"One or two query entries a line tile fills between: two fill the space between their lines, one the space between its line and its comparison period's, which needs time.compare.",
	fromZero: "Start a line tile's value axis at zero, even when its values sit far above it.",
	joinGaps:
		"Draw a line tile's lines straight on over the periods with no value, in place of a break; lines filled between or around still break.",
	columns:
		"Draw each small chart as columns standing on zero instead of a line; a value that does not add up stays a line.",
	fit: 'A line through a scatter tile\'s points: "line" for a straight line by least squares, "smooth" for a curve that follows them; with groups, one for each group.',
	corners:
		"Names for a scatter tile's four corners, in reading order (top left, top right, bottom left, bottom right); with across and up, the points in each named quarter are counted.",
	panels:
		"Draw a scatter tile's groups each in a small plot of its own, all on the same two axes; it needs a second field to group the points by.",
	image:
		"A field of a scatter tile's query whose cells are the address of a picture (https: or data:image/) drawn as each point's mark; that field is then not the group.",
	across:
		"The query entry whose value, the same in every row (a calc of a constant, or of the total), is a level on a scatter tile's first value: a line up the plot, which with up parts it in four.",
	up: "The query entry whose value, the same in every row (a calc of a constant, or of the total), is a level on a scatter tile's second value: a line across the plot, which with across parts it in four.",
	low: "The query entry that is the low end of each row's interval on an interval tile; it needs high, and the estimate is the first other value.",
	high: "The query entry that is the high end of each row's interval on an interval tile; it needs low, and the estimate is the first other value.",
	reference:
		"The query entry whose value, the same in every row (a calc of a constant), is the line an interval tile judges each interval by: a row is coloured only when its whole interval is clear of it. Its label names the line.",
	intervalLabel:
		'What an interval tile\'s span is, said under the chart: "95% interval". Without it the span is named by its two ends.',
	fromLabel:
		"The word over a loom tile's left side, where each amount came from: \"Last year\". Without it, the name of the query's first field; empty, no word.",
	toLabel:
		"The word over a loom tile's right side, where each amount went: \"This year\". Without it, the name of the query's second field; empty, no word.",
	title: "The query entry shown as the row's title.",
	subtitle: "Query entries shown under the title, joined with a dot.",
	avatar: "The query entry whose initials make the row's avatar.",
	meta: "The query entry shown as the number at the end of the row.",
	href: 'A link per row, a path on this site, with {entry} replaced by that entry\'s value: "/tasks/{id}".',
};

/** A kind of widget the library draws. A host's own kind is not here: its options are its own. */
export type DisplayKind = keyof typeof DISPLAY_OPTIONS;
/** The name of an option of any kind of widget the library draws, the shared ones among them. */
export type DisplayOptionName = {
	[K in DisplayKind]: keyof (typeof DISPLAY_OPTIONS)[K];
}[DisplayKind];
/** The options a kind of widget reads, each of its type. */
export type DisplayOf<K extends DisplayKind, Field extends string = string> = {
	readonly [P in keyof (typeof DISPLAY_OPTIONS)[K]]?: ValueOf<
		(typeof DISPLAY_OPTIONS)[K][P],
		Field
	>;
};

export const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown) => typeof value === "string";

/** Whether the runtime knows a zone's name, asked of Intl: a browser reading a display loads no calendar for it. */
function isZone(value: unknown): boolean {
	if (typeof value !== "string") return false;
	try {
		new Intl.DateTimeFormat("en", { timeZone: value }).format(0);
		return true;
	} catch {
		return false;
	}
}

const isComparisonFields = (fields: unknown) =>
	Array.isArray(fields) &&
	fields.length > 0 &&
	fields.length <= 2 &&
	Array.from(fields).every((field) => typeof field === "string" && field.trim().length > 0) &&
	new Set(fields).size === fields.length;

/**
 * Each option type: whether a value is of it, what it takes in words, and the part of a stored
 * value a renderer can use (`read`). The types are what the renderers always read, no narrower:
 * any text, the empty one included (`empty: ""` shows nothing), a list of texts of any length.
 * Only `colors` reads in part: a colour that is not text is left out and the others kept.
 */
type OptionRule = {
	fits: (value: unknown) => boolean;
	takes: string;
	read?: (v: unknown) => unknown;
};
const TYPES: Record<OptionType, OptionRule> = {
	boolean: { fits: (v) => typeof v === "boolean", takes: "true or false" },
	text: { fits: isText, takes: "text" },
	zone: { fits: isZone, takes: 'a time zone ("Europe/Paris")' },
	places: {
		fits: (v) => Number.isInteger(v) && Number(v) >= 0 && Number(v) <= PLACES_MOST,
		takes: `a whole number of decimal places, 0 to ${String(PLACES_MOST)}`,
	},
	fit: { fits: (v) => v === "line" || v === "smooth", takes: '"line" or "smooth"' },
	// A link a viewer follows: an unsafe stored one (javascript:, another site by "//") is never read.
	link: {
		fits: (v) => isText(v) && linkWhereIssues(v, false).length === 0,
		takes: 'a path on this site, starting with one "/" ("/tasks/{id}")',
	},
	texts: {
		fits: (v) => Array.isArray(v) && v.every((entry) => isText(entry)),
		takes: "a list of texts",
	},
	comparisons: {
		fits: (v) => isRecord(v) && Object.values(v).every((fields) => isComparisonFields(fields)),
		takes: "one or two distinct drill fields for each group value",
	},
	columns: {
		fits: (v) => isRecord(v) && Object.values(v).every((column) => isColumnSetting(column)),
		takes: `a setting for each query entry: label, width (${String(COLUMN_LEAST)} to ${String(COLUMN_MOST)}), hidden, places (0 to ${String(PLACES_MOST)}) or durationUnit`,
		read: (v) =>
			isRecord(v)
				? Object.fromEntries(Object.entries(v).filter(([, column]) => isColumnSetting(column)))
				: undefined,
	},
	colors: {
		fits: (v) => isRecord(v) && Object.values(v).every((color) => isText(color)),
		takes: "a colour for each series label, as text",
		read: (v) =>
			isRecord(v)
				? Object.fromEntries(Object.entries(v).filter(([, color]) => isText(color)))
				: undefined,
	},
};

/** The part of a stored option a renderer can use: all of it when it is of its type, else what `read` keeps. */
function usable(type: OptionType, value: unknown): unknown {
	const rule = TYPES[type];
	return rule.fits(value) ? value : rule.read?.(value);
}

/** A kind's options by name; none for a kind the library does not draw. */
function optionsOf(kind: string): Readonly<Record<string, OptionType>> | undefined {
	return Object.hasOwn(DISPLAY_OPTIONS, kind)
		? // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- hasOwn has just shown kind is a key
			DISPLAY_OPTIONS[kind as DisplayKind]
		: undefined;
}

/** The options a kind takes, each with its type: a host's own kind takes the ones every kind does. */
export const displayOptionsOf = (kind: string): Readonly<Record<string, OptionType>> =>
	optionsOf(kind) ?? SHARED;

/** The options a display sets that are not of their type, by name. */
function misfits(options: Readonly<Record<string, OptionType>>, display: Record<string, unknown>) {
	return Object.entries(options).filter(
		([name, type]) => display[name] !== undefined && !TYPES[type].fits(display[name]),
	);
}

/**
 * What is wrong with a widget's display for its kind: each option of the wrong type, at its
 * path. None for a kind the library does not draw, and none for an option it does not know.
 */
export function displayIssues(kind: string, display: unknown, path: Issue["path"] = []): Issue[] {
	const options = optionsOf(kind);
	if (display === undefined || options === undefined) return [];
	if (!isRecord(display))
		return [{ code: "DISPLAY_INVALID", message: "display is an object of options.", path }];
	return misfits(options, display).flatMap(([name, type]) => {
		const value = display[name];
		const pathToOption = [...path, name];
		if (type === "comparisons" && isRecord(value))
			return Object.keys(value)
				.filter((key) => !isComparisonFields(value[key]))
				.map((key) => ({
					code: "DISPLAY_INVALID" as const,
					message: `The comparison for "${key}" needs one or two distinct drill fields.`,
					path: [...pathToOption, key],
				}));
		return [
			{
				code: "DISPLAY_INVALID" as const,
				message: `A ${kind}'s ${name} is ${TYPES[type].takes}.`,
				path: pathToOption,
			},
		];
	});
}

/**
 * Each option a display sets that its kind does not take, at its path, with the option it most
 * likely meant. None for a kind the library does not draw: a host's own kind keeps its own.
 */
export function unknownDisplayIssues(kind: string, display: unknown, path: Issue["path"]) {
	const options = optionsOf(kind);
	if (options === undefined || !isRecord(display)) return [];
	const known = Object.keys(options);
	return Object.keys(display)
		.filter((name) => !Object.hasOwn(options, name))
		.map((name) => ({
			code: "DISPLAY_INVALID" as const,
			message: `A ${kind} has no option "${name}".${didYouMean(name, known)} Its options are ${known.join(", ")}.`,
			path: [...path, name],
		}));
}

/**
 * A widget's options as its kind reads them: each option it knows, when it is of its type. A
 * stored option of the wrong type (written before options were checked, or by hand) is left
 * out, never guessed at, so a renderer needs no check of its own; of a map of colours, the
 * colours that are text are kept.
 */
export function displayOf<K extends DisplayKind>(kind: K, display: unknown): DisplayOf<K> {
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- each entry was just checked against its option's type
	return read(DISPLAY_OPTIONS[kind], display) as DisplayOf<K>;
}

/** The options of a table of options that a stored display holds, each when it is of its type. */
function read(options: Readonly<Record<string, OptionType>>, display: unknown) {
	const given = isRecord(display) ? display : {};
	return Object.fromEntries(
		Object.entries(options).flatMap(([name, type]) => {
			const value = usable(type, given[name]);
			return value === undefined ? [] : [[name, value]];
		}),
	);
}

/** The options every widget takes, whatever draws it. */
export type SharedDisplay = { readonly [P in keyof typeof SHARED]?: ValueOf<(typeof SHARED)[P]> };

/** The options every widget takes, whatever draws it (`SHARED_OPTIONS`), and no option of any one kind. */
export const sharedDisplay = (display: unknown): SharedDisplay => read(SHARED, display);
