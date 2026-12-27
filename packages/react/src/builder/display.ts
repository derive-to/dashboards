import {
	type ComparisonFields,
	comparisonsByQuery,
	DISPLAY_OPTIONS,
	displayOf,
	displayOptionsOf,
	type EntryId,
	entriesNamed,
	entryNamed,
	isRecord,
	namesValues,
	type OptionType,
	refusedDisplayOptions,
	SHARED_OPTIONS,
	type StoredFormulaNode,
	type StoredQuery,
} from "@derive-to/dashboards-core";
import { listParts } from "../renderers/list-parts";

// How a tile looks, as the builder edits it: which of a kind's display options it offers for a
// query, setting and clearing one, and keeping the rest valid as the query or the kind changes.
// Core owns what an option is: its type, whether it names a value of the query, which options
// every kind takes, and which comparisons a query refuses. The builder reads each of those and
// keeps only its own reading on top: which list parts name an entry, and when there is a choice.

/** A widget's display as the builder holds it: options by name, a host's own among them. */
export type Display = Readonly<Record<string, unknown>>;

/** How an option is set: one entry, several entries, on or off, a line of text, or a count of places. */
type Shape = "entry" | "entries" | "boolean" | "text" | "fit" | "places";

/** The entries an option may name: the query's values (measures and calcs), its fields, or any entry. */
type Names = "values" | "fields" | "any";

/** How the builder edits an option: its shape and, for one that names entries, which. */
type Rule =
	| { shape: "boolean" | "text" | "fit" | "places" }
	| { shape: "entry" | "entries"; names: Names };

/**
 * The parts of a list row that name an entry of the query, any entry. The server does not check
 * them, since a list draws whatever entry it is given; this is how the list renderer reads them,
 * so the builder offers a choice of entries rather than a line of text.
 */
const NAMES_ANY: ReadonlySet<string> = new Set(["title", "subtitle", "avatar", "meta"]);

/**
 * The options that name a field of the query: a scatter's pictures, whose cells are each
 * point's picture. The tile reads only a field there, not a value.
 */
const NAMES_FIELDS: ReadonlySet<string> = new Set(["image"]);

/**
 * How many of the entries an option may name a query needs before the option is a choice to
 * make, one unless said. This is the editor's choice, not a rule the server checks: a number's
 * main and second figure, its target, and a bar's mark or a bar's or a line's level to read
 * against need two values, since with one the tile already shows it and a second figure or a
 * mark of the same value is never drawn. A scatter's level parts the plot beside its two values
 * across and up, so it needs three; an interval's low and high are beside its estimate, three,
 * and its line beside all three, four. A scatter's pictures are a field besides the one each
 * point is, so they need two fields.
 */
const LEAST: Readonly<Record<string, number>> = {
	value: 2,
	secondary: 2,
	target: 2,
	against: 2,
	parts: 2,
	around: 2,
	across: 3,
	up: 3,
	low: 3,
	high: 3,
	reference: 4,
	image: 2,
};

/** Which entries an option of a kind names: values by core's rule, fields or any by the tiles'; else none. */
function namesOf(kind: string, name: string): Names | undefined {
	if (namesValues(kind, name)) return "values";
	if (NAMES_FIELDS.has(name)) return "fields";
	return NAMES_ANY.has(name) ? "any" : undefined;
}

/**
 * How the builder edits an option of a kind, from its type in core. A map of colours and a
 * table's comparisons have none: they need editors of their own, so the builder keeps them as
 * they are, and so is a list of texts that names no entry.
 */
function ruleOf(kind: string, name: string, type: OptionType): Rule | undefined {
	if (type === "boolean") return { shape: "boolean" };
	// A link is written as text; core refuses one that goes off-site or runs script.
	if (type === "link") return { shape: "text" };
	// A trend line is one of a few: a menu, not a word to type.
	if (type === "fit") return { shape: "fit" };
	if (type === "places") return { shape: "places" };
	if (type !== "text" && type !== "texts") return undefined;
	const names = namesOf(kind, name);
	if (names !== undefined) return { shape: type === "text" ? "entry" : "entries", names };
	return type === "text" ? { shape: "text" } : undefined;
}

/** The options of a kind the builder edits, each with its rule: its own first, then the shared. */
function editedRules(kind: string): [string, Rule][] {
	const options = Object.entries(displayOptionsOf(kind));
	const own = options.filter(([name]) => !SHARED_OPTIONS.includes(name));
	const shared = options.filter(([name]) => SHARED_OPTIONS.includes(name));
	return [...own, ...shared].flatMap(([name, type]): [string, Rule][] => {
		const rule = ruleOf(kind, name, type);
		return rule === undefined ? [] : [[name, rule]];
	});
}

/** The options whose entry may be a figure typed in place: a goal is a number, not a formula. */
export const TAKES_FIGURE: ReadonlySet<string> = new Set(["target"]);

// Two underscores: an id made from a name (`freshId`) never has two in a row, so no entry a
// person names can take a figure's id.
const FIGURE = "__figure";

/**
 * The ids a figure typed for a display option (a number's target) may take: the option's own
 * first, then numbered ones, for a query that already holds a calc of that id it did not make.
 */
export const figureId = (option: string, n = 1): EntryId =>
	n === 1 ? `${option}${FIGURE}` : `${option}${FIGURE}_${n}`;
/**
 * Whether a calc is a figure the builder typed: one number, marked with the option it was typed
 * for (`typedFor`). A host's own calc, whatever its id, is never taken for one.
 */
export const isTypedFigure = (calc: {
	formula: StoredFormulaNode;
	typedFor?: string | undefined;
}): calc is { formula: { lit: number }; typedFor: string } =>
	calc.typedFor !== undefined && "lit" in calc.formula && typeof calc.formula.lit === "number";

/** The figures the builder typed in a query: each calc's id, and the option it is for. */
export const typedFigures = (query: StoredQuery | undefined): ReadonlyMap<EntryId, string> =>
	new Map(
		(query?.calc ?? []).flatMap((c) => (isTypedFigure(c) ? [[c.id, c.typedFor] as const] : [])),
	);

/** One option the builder offers: its name, how it is set, and the entries it may name in query order. */
export type Offer = { name: string; shape: Shape; entries: readonly EntryId[] };

/** The entries of a query an option may name, in the query's order: measures, groups, calcs. */
function entriesFor(names: Names, query: StoredQuery | undefined): EntryId[] {
	if (query === undefined) return [];
	const measures = query.measures.map((m) => m.id);
	const groups = (query.dimensions ?? []).map((d) => d.id);
	const calcs = (query.calc ?? []).map((c) => c.id);
	if (names === "values") return [...measures, ...calcs];
	if (names === "fields") return groups;
	return [...measures, ...groups, ...calcs];
}

/** How many values a query has: its measures and calcs. */
const valueCount = (query: StoredQuery) => query.measures.length + (query.calc ?? []).length;

/**
 * What a query must have for an option to draw anything: a small chart is of time buckets, and
 * a change is from a period the query compares with. Columns shaded by value and small charts
 * of columns are drawn over time; a goal is a value the bars are read against, so a second
 * value; a fill between lines is over time, to the period before or to a second value.
 */
const NEEDS: Readonly<Record<string, (query: StoredQuery) => boolean>> = {
	trend: (query) => query.time?.grain !== undefined,
	change: (query) => query.time?.compare !== undefined,
	changePlaces: (query) => query.time?.compare !== undefined,
	shade: (query) => query.time?.grain !== undefined,
	striped: (query) => query.time?.grain !== undefined,
	valueLabels: (query) => query.time?.grain !== undefined,
	columns: (query) => query.time?.grain !== undefined,
	fromZero: (query) => query.time?.grain !== undefined,
	joinGaps: (query) => query.time?.grain !== undefined,
	goal: (query) => valueCount(query) >= 2,
	between: (query) =>
		query.time?.grain !== undefined && (query.time.compare !== undefined || valueCount(query) >= 2),
};

/** Whether an option would draw anything for a query: one that needs what the query lacks would not. */
const applies = (name: string, query: StoredQuery | undefined) =>
	!Object.hasOwn(NEEDS, name) || (query !== undefined && NEEDS[name]?.(query) === true);

/**
 * What the builder offers for a kind and a query, in the order it shows them. An option that
 * names entries is left out when the query has fewer than it needs to make a choice, and one
 * that would draw nothing for the query (`NEEDS`) is left out too.
 */
export function offers(kind: string, query: StoredQuery | undefined): Offer[] {
	return editedRules(kind).flatMap(([name, rule]): Offer[] => {
		if (!applies(name, query)) return [];
		if (!("names" in rule)) return [{ name, shape: rule.shape, entries: [] }];
		// A figure typed for an option is that option's alone: no other option names it, and it is
		// no second value that gives another option a choice to make.
		const all = entriesFor(rule.names, query);
		const typed = typedFigures(query);
		const entries = all.filter((id) => !typed.has(id) || typed.get(id) === name);
		const picks = all.filter((id) => !typed.has(id)).length;
		// An option that takes a typed figure is offered whatever the query holds: a target is
		// typed for a number of one measure too.
		const enough = picks >= (LEAST[name] ?? 1) || TAKES_FIGURE.has(name);
		return enough ? [{ name, shape: rule.shape, entries }] : [];
	});
}

/**
 * The entries an option names, as their own ids; a name the query does not have is left out.
 * Core reads the names (`entriesNamed`), as the renderers and the server's check do.
 */
export const chosen = (display: Display, query: StoredQuery | undefined, name: string): EntryId[] =>
	entriesNamed(query, display[name]);

/**
 * Whether a several-entry option, left unset, has the tile fill it for itself: a list row's line
 * under its title. Cleared, such an option is kept as an empty list, which says "nothing there".
 */
const fillsItself = (name: string) => name === "subtitle";

/**
 * The entries a several-entry option draws: the ones it names, or, where the tile fills the
 * option itself while it is unset, the ones the tile picks (`listParts`). It is what the
 * builder ticks, so its Options say what the tile draws.
 */
export function drawn(display: Display, query: StoredQuery | undefined, name: string): EntryId[] {
	if (!fillsItself(name) || display[name] !== undefined) return chosen(display, query, name);
	const one = (part: string) => chosen(display, query, part)[0];
	const named = {
		title: one("title"),
		subtitle: undefined,
		avatar: one("avatar"),
		meta: one("meta"),
	};
	const groups = (query?.dimensions ?? []).map((d) => d.id);
	return [...listParts(named, { groups, value: entriesFor("values", query).at(-1) }).subtitle];
}

/** Whether a value is an option's default, which is stored as no option at all. */
const isDefault = (value: unknown) =>
	value === undefined ||
	value === false ||
	value === "" ||
	(Array.isArray(value) && value.length === 0);

/** The display with one option set: text trimmed, and an option back at its default removed. */
export function setOption(display: Display, name: string, value: unknown): Display {
	const { [name]: _old, ...rest } = display;
	const set = typeof value === "string" ? value.trim() : value;
	return isDefault(set) ? rest : { ...rest, [name]: set };
}

/**
 * The display with one entry of a several-entry option ticked or unticked, kept in query order.
 * It starts from what the tile draws, so unticking a line the tile filled itself clears it.
 */
export function toggleEntry(
	display: Display,
	query: StoredQuery | undefined,
	change: { name: string; entry: EntryId; on: boolean },
): Display {
	const rule = ruleAnywhere(change.name);
	if (rule === undefined || !("names" in rule)) return display;
	const picked = new Set(drawn(display, query, change.name));
	if (change.on) picked.add(change.entry);
	else picked.delete(change.entry);
	const kept = entriesFor(rule.names, query).filter((id) => picked.has(id));
	// An option the tile fills itself is kept even when empty: removed, the tile would fill it again.
	return fillsItself(change.name)
		? { ...display, [change.name]: kept }
		: setOption(display, change.name, kept);
}

/**
 * Whether a one-entry option, left unset, has the tile pick for itself (a number's main figure,
 * a list row's title and number) rather than show nothing there.
 */
export const choosesItself = (name: string) => ["value", "title", "meta"].includes(name);

/**
 * How the builder edits an option, in whichever kind of the library takes it: an option's name
 * means the same in every kind that has it.
 */
function ruleAnywhere(name: string): Rule | undefined {
	return Object.keys(DISPLAY_OPTIONS)
		.flatMap((kind) => editedRules(kind))
		.find(([own]) => own === name)?.[1];
}

/** A query before and after a change, and the kind the widget has after it. */
export type Fit = { kind: string; before: StoredQuery | undefined; after: StoredQuery | undefined };

/** The entry a name means in a query, as core reads it; none with no query. */
const entryIn = (query: StoredQuery | undefined, name: string) =>
	query === undefined ? undefined : entryNamed(query, name);

/**
 * A name kept across a change: as it was while it still means the same entry, as that entry's
 * own id when an alias now means another, and none when the entry is gone or may not be named.
 */
function keptName(name: string, names: Names, fit: Fit): string | undefined {
	const was = entryIn(fit.before, name);
	if (was === undefined || !entriesFor(names, fit.after).includes(was)) return undefined;
	return entryIn(fit.after, name) === was ? name : was;
}

/** An option that names entries, after a change; a value of another type is left as it is. */
function keptNames(value: unknown, names: Names, fit: Fit): unknown {
	if (typeof value === "string") return keptName(value, names, fit);
	if (!Array.isArray(value)) return value;
	return value.flatMap((name: unknown) => {
		if (typeof name !== "string") return [name];
		const kept = keptName(name, names, fit);
		return kept === undefined ? [] : [kept];
	});
}

/**
 * A table's comparisons after a change: none when the query reads another source now, since
 * their fields are that source's, and else without each comparison core refuses for the query
 * alone (all of them once it groups by nothing). A value core cannot read is left as it is.
 */
function fittedComparisons(value: unknown, fit: Fit): [string, unknown][] {
	if (fit.before?.source !== fit.after?.source) return [];
	const { comparisons } = displayOf("table", { comparisons: value });
	if (comparisons === undefined) return [["comparisons", value]];
	const byQuery = comparisonsByQuery(fit.after, comparisons);
	if (!byQuery.grouped) return [];
	if (byQuery.refused.length === 0) return [["comparisons", value]];
	const kept: Record<string, ComparisonFields> = Object.fromEntries(
		Object.entries(comparisons).filter(([key]) => !byQuery.refused.includes(key)),
	);
	return Object.keys(kept).length === 0 ? [] : [["comparisons", kept]];
}

/**
 * What is set of a table's columns after a change: only of the entries the query still has, so
 * one added later under a name used before starts as it is, not out of sight.
 */
function fittedColumns(name: string, value: unknown, fit: Fit): [string, unknown][] {
	const query = fit.after;
	const has = (id: string) => id === TIME || (query !== undefined && entryNamed(query, id) === id);
	if (Array.isArray(value)) {
		const kept = value.filter((id) => typeof id === "string" && has(id));
		return kept.length === 0 ? [] : [[name, kept]];
	}
	if (!isRecord(value)) return [[name, value]];
	const kept = Object.entries(value).filter(([id]) => has(id));
	return kept.length === 0 ? [] : [[name, Object.fromEntries(kept)]];
}

/** The column of a query's time buckets, which is no entry of it. */
const TIME = "t";

/** Whether a kind is one the library draws, whose options core knows whole. */
const isLibraryKind = (kind: string) => Object.hasOwn(DISPLAY_OPTIONS, kind);

/** Whether some kind the library draws takes an option by this name. */
const knownAnywhere = (name: string) =>
	Object.keys(DISPLAY_OPTIONS).some((kind) => Object.hasOwn(displayOptionsOf(kind), name));

/**
 * Whether an option is one of the library's that this kind of the library's does not take
 * (colours on a number, comparisons on a bar): core refuses it in a dashboard's own widget, so
 * it goes with the change. A host's own option, and any option of a host's own kind, is not
 * the library's to judge.
 */
const untaken = (kind: string, name: string) =>
	isLibraryKind(kind) && knownAnywhere(name) && !Object.hasOwn(displayOptionsOf(kind), name);

/** The options whose own shape says what is left of them. */
const FITTED: Readonly<Record<string, (value: unknown, fit: Fit) => [string, unknown][]>> = {
	comparisons: fittedComparisons,
	columnSettings: (value, fit) => fittedColumns("columnSettings", value, fit),
	columnOrder: (value, fit) => fittedColumns("columnOrder", value, fit),
};

/**
 * One option after a change, or none to drop it. Only an option the builder edits is touched:
 * dropped when the kind does not take it, and narrowed to the entries still there when it names
 * some, dropped once none are left. Comparisons are narrowed as core says.
 */
function fitted(name: string, value: unknown, fit: Fit): [string, unknown][] {
	if (untaken(fit.kind, name)) return [];
	const own = FITTED[name];
	if (own !== undefined) return own(value, fit);
	const rule = editedRules(fit.kind).find(([option]) => option === name)?.[1];
	if (rule === undefined) return ruleAnywhere(name) === undefined ? [[name, value]] : [];
	if (!("names" in rule)) return [[name, value]];
	const kept = keptNames(value, rule.names, fit);
	return isDefault(kept) && !isDefault(value) ? [] : [[name, kept]];
}

/** The display without each option core still refuses for naming what is no value of the query. */
function withoutRefused(display: Display, fit: Fit): Display {
	const queries = fit.after === undefined ? {} : { main: fit.after };
	const refused = refusedDisplayOptions({ kind: fit.kind, title: "", queries, display });
	if (refused.length === 0) return display;
	return Object.fromEntries(Object.entries(display).filter(([name]) => !refused.includes(name)));
}

/**
 * The display after the query or the kind changed. An option of the library's is dropped when
 * the kind does not take it (colours and comparisons among them), and one that names entries is
 * narrowed to the entries the query still has; comparisons go where core refuses them for the
 * query, or when the source changed; then whatever core's check of the names of values still
 * refuses is dropped. A host's own option stays exactly as it was, and so do colours on a kind
 * that takes them. Core's checks that need the model (a comparison by a field no drill may
 * read) are left to the server.
 */
export function pruned(display: Display, fit: Fit): Display {
	const fittedDisplay = Object.fromEntries(
		Object.entries(display).flatMap(([name, value]) => fitted(name, value, fit)),
	);
	return withoutRefused(fittedDisplay, fit);
}

/**
 * Whether a display holds an option the builder does not offer for this kind and query, kept as
 * it is: a host's own, colours, comparisons, or one with no choice to show (a number's main
 * figure with one value).
 */
export function keepsOthers(
	kind: string,
	query: StoredQuery | undefined,
	display: Display | undefined,
) {
	const offered = new Set(offers(kind, query).map((offer) => offer.name));
	return Object.keys(display ?? {}).some((name) => !offered.has(name));
}
