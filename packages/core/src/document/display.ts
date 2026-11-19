import type { Issue } from "../types/primitives";
import { canonical } from "../value/canonical";
import { displayEntryIssues } from "./display-entries";
import type { Doc, Widget } from "./types";

// What each kind of widget the library draws reads from `display`, typed. In a document
// `display` stays a loose bag: a host's own renderer keeps its own options there, and an option
// a newer release wrote survives a round trip. This table says which options the built-in
// kinds take and of what type, so the builder and an agent know what can be set, a wrong one is
// refused when an edit sets it, and a renderer reads a typed value. It is plain data, checked
// here without the schema library, so the reducer and a browser read it too.

/** The types an option may have. */
type OptionType = "boolean" | "text" | "texts" | "colors" | "comparisons";

type ComparisonFields = readonly [string] | readonly [string, string];

type ValueOf<T> = T extends "comparisons"
	? Readonly<Record<string, ComparisonFields>>
	: T extends "boolean"
		? boolean
		: T extends "text"
			? string
			: T extends "texts"
				? readonly string[]
				: Readonly<Record<string, string>>;

/** Options every widget takes. */
const SHARED = { keepDateRange: "boolean", empty: "text" } as const;
const CHART = { ...SHARED, colors: "colors" } as const;

/** The options of each kind of widget the library draws, and each option's type. */
export const DISPLAY_OPTIONS = {
	number: { ...SHARED, value: "text", secondary: "text" },
	table: {
		...SHARED,
		bars: "texts",
		heat: "texts",
		compact: "boolean",
		comparisons: "comparisons",
	},
	list: { ...SHARED, title: "text", subtitle: "texts", avatar: "text", meta: "text", href: "text" },
	line: CHART,
	bar: { ...CHART, against: "text" },
	area: { ...CHART, share: "boolean" },
	multiples: { ...CHART, ownScales: "boolean" },
	heatmap: SHARED,
	funnel: SHARED,
} as const satisfies Record<string, Record<string, OptionType>>;

/** What each option does, for the builder and for an agent reading a tool definition. */
export const DISPLAY_HELP: Readonly<Record<string, string>> = {
	keepDateRange: "Keep the widget's own date range over the viewer's and the dashboard's.",
	empty: "What the tile says when its answer has no rows.",
	value:
		"The query entry a number tile shows large. Without it: a calc when the query has one, else its first value.",
	secondary:
		"A query entry a number tile shows as a second, smaller figure under the number, beside its label.",
	bars: "Query entries drawn with a bar in each cell, as long as the value is beside the column's largest.",
	heat: "Query entries whose cells are shaded by their value, darker for more.",
	comparisons:
		"For a value of the first grouping column, name the drill field for its comparison table and optionally the field to expand each group by.",
	compact: "Draw a table's rows closer together.",
	colors: "A colour per series, by the series' label: any CSS colour.",
	against:
		"The query entry each bar is read against (a goal, the average of all): drawn as a tick on the bar, not as a bar of its own.",
	share: "Draw each band of an area chart as its share of the whole, the stack filling the plot.",
	ownScales:
		"Give each small chart its own value axis; without it they share one, so their heights compare.",
	title: "The query entry shown as the row's title.",
	subtitle: "Query entries shown under the title, joined with a dot.",
	avatar: "The query entry whose initials make the row's avatar.",
	meta: "The query entry shown as the number at the end of the row.",
	href: 'A link per row, with {entry} replaced by that entry\'s value: "/tasks/{id}".',
};

/** A kind of widget the library draws. A host's own kind is not here: its options are its own. */
export type DisplayKind = keyof typeof DISPLAY_OPTIONS;
/** The options a kind of widget reads, each of its type. */
export type DisplayOf<K extends DisplayKind> = {
	readonly [P in keyof (typeof DISPLAY_OPTIONS)[K]]?: ValueOf<(typeof DISPLAY_OPTIONS)[K][P]>;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown) => typeof value === "string";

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
	texts: {
		fits: (v) => Array.isArray(v) && v.every((entry) => isText(entry)),
		takes: "a list of texts",
	},
	comparisons: {
		fits: (v) =>
			isRecord(v) &&
			Object.values(v).every(
				(fields) =>
					Array.isArray(fields) &&
					fields.length > 0 &&
					fields.length <= 2 &&
					fields.every((field) => typeof field === "string" && field.trim().length > 0) &&
					new Set(fields).size === fields.length,
			),
		takes: "one or two distinct drill fields for each group value",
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
	return misfits(options, display).map(([name, type]) => ({
		code: "DISPLAY_INVALID",
		message: `A ${kind}'s ${name} is ${TYPES[type].takes}.`,
		path: [...path, name],
	}));
}

/**
 * What is wrong with one widget's display: each option of the wrong type for its kind, and
 * each option that names a value its query does not have (`displayEntryIssues`).
 */
function widgetDisplayIssues(widget: Widget, path: Issue["path"]): Issue[] {
	return [...displayIssues(widget.kind, widget.display, path), ...displayEntryIssues(widget, path)];
}

/** Every widget of a document whose display does not fit its kind or its query, at `widgets.<id>.display`. */
export function documentDisplayIssues(doc: Doc): Issue[] {
	return Object.entries(doc.widgets).flatMap(([id, widget]) =>
		widgetDisplayIssues(widget, ["widgets", id, "display"]),
	);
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

/** An option as an object holds it: none when it has no such option, which is not the same as holding null. */
const held = (display: Record<string, unknown>, option: string) =>
	Object.hasOwn(display, option) ? { is: display[option] ?? null } : null;

/**
 * What an edit did wrong to a display: each option of the wrong type that the edit set or
 * changed, at `widgets.<id>.display.<option>`. Only what the edit touched is checked: an option
 * stored before options were typed stays as it is, so it never blocks an edit of something
 * else, and replaying a draft's own commands never refuses one that was accepted.
 */
export function editedDisplayIssues(before: Doc, after: Doc): Issue[] {
	return Object.entries(after.widgets).flatMap(([id, widget]) => {
		const was: unknown = before.widgets[id]?.display;
		const old = isRecord(was) ? was : {};
		const now: unknown = widget.display;
		return widgetDisplayIssues(widget, ["widgets", id, "display"]).filter((found) => {
			// An issue names one option, or the display itself when it is not an object at all.
			const option = String(found.path.at(-1));
			const [set, had] = isRecord(now) ? [held(now, option), held(old, option)] : [now, was];
			return canonical(set ?? null) !== canonical(had ?? null);
		});
	});
}

/** The options every widget takes, whatever draws it. */
export type SharedDisplay = { readonly [P in keyof typeof SHARED]?: ValueOf<(typeof SHARED)[P]> };

/** The options every widget takes, whatever draws it: `keepDateRange` and `empty`, and no option of any one kind. */
export const sharedDisplay = (display: unknown): SharedDisplay => read(SHARED, display);
