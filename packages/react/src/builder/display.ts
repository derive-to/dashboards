import {
	DISPLAY_OPTIONS,
	type EntryId,
	entryAliases,
	type StoredQuery,
} from "@derive-to/dashboards-core";

// How a tile looks, as the builder edits it: which of a kind's display options it offers for a
// query, setting and clearing one, and keeping the rest valid as the query or the kind changes.
// Which entries an option may name follows the server's rule in core (`display-entries.ts`):
// a number's value and second figure, a table's bars and shading and a bar's mark to read
// against name a measure or a calc; a list's row parts have no such rule, so any entry.

/** A widget's display as the builder holds it: options by name, a host's own among them. */
export type Display = Readonly<Record<string, unknown>>;

/** How an option is set: one entry, several entries, on or off, or a line of text. */
export type Shape = "entry" | "entries" | "boolean" | "text";

/** The entries an option may name: the query's values (measures and calcs), or any entry. */
type Names = "values" | "any";

/**
 * How an option is set and, for one that names entries, which it may name and how many the query
 * needs before there is a choice to make (`least`, one unless said).
 */
type Rule =
	| { shape: "boolean" | "text" }
	| { shape: "entry" | "entries"; names: Names; least?: number };

/**
 * The options the builder edits. A map of colours and a table's comparisons are not here: they
 * need editors of their own, so the builder keeps them as they are. A number's main and second
 * figure and a bar's mark to read against need two values: with one, the tile already shows it
 * and a second figure or a mark of the same value is never drawn.
 */
const RULES: Readonly<Record<string, Rule>> = {
	value: { shape: "entry", names: "values", least: 2 },
	secondary: { shape: "entry", names: "values", least: 2 },
	against: { shape: "entry", names: "values", least: 2 },
	bars: { shape: "entries", names: "values" },
	heat: { shape: "entries", names: "values" },
	title: { shape: "entry", names: "any" },
	subtitle: { shape: "entries", names: "any" },
	avatar: { shape: "entry", names: "any" },
	meta: { shape: "entry", names: "any" },
	href: { shape: "text" },
	full: { shape: "boolean" },
	compact: { shape: "boolean" },
	share: { shape: "boolean" },
	ownScales: { shape: "boolean" },
	keepDateRange: { shape: "boolean" },
	empty: { shape: "text" },
};

/** The options every kind takes, a host's own kind too; offered after a kind's own. */
const SHARED: readonly string[] = ["keepDateRange", "empty"];

/** Whether a kind takes an option the builder edits beyond the two every kind has. */
export const hasOwnOptions = (kind: string) =>
	editedOptions(kind).some((name) => !SHARED.includes(name));

/** One option the builder offers: its name, how it is set, and the entries it may name in query order. */
export type Offer = { name: string; shape: Shape; entries: readonly EntryId[] };

/** The options a kind takes that the builder edits: its own first, then the two every kind has. */
export function editedOptions(kind: string): readonly string[] {
	const own = Object.entries(DISPLAY_OPTIONS).find(([name]) => name === kind)?.[1] ?? {};
	const mine = Object.keys(own).filter(
		(name) => Object.hasOwn(RULES, name) && !SHARED.includes(name),
	);
	return [...mine, ...SHARED];
}

/** The entries of a query an option may name, in the query's order: measures, groups, calcs. */
function entriesFor(names: Names, query: StoredQuery | undefined): EntryId[] {
	if (query === undefined) return [];
	const measures = query.measures.map((m) => m.id);
	const calcs = (query.calc ?? []).map((c) => c.id);
	if (names === "values") return [...measures, ...calcs];
	return [...measures, ...(query.dimensions ?? []).map((d) => d.id), ...calcs];
}

/**
 * What the builder offers for a kind and a query, in the order it shows them. An option that
 * names entries is left out when the query has fewer than it needs to make a choice.
 */
export function offers(kind: string, query: StoredQuery | undefined): Offer[] {
	return editedOptions(kind).flatMap((name): Offer[] => {
		const rule = RULES[name];
		if (rule === undefined) return [];
		if (!("names" in rule)) return [{ name, shape: rule.shape, entries: [] }];
		const entries = entriesFor(rule.names, query);
		return entries.length < (rule.least ?? 1) ? [] : [{ name, shape: rule.shape, entries }];
	});
}

/**
 * The entry of a query a name means, read as the renderers and the server read it: an entry's
 * own id first, else the id its column has in an answer (m1, d1, c1).
 */
function ownId(query: StoredQuery | undefined, name: string): EntryId | undefined {
	if (query === undefined) return undefined;
	const aliases = entryAliases(query);
	if (aliases.has(name)) return name;
	return [...aliases].find(([, alias]) => alias === name)?.[0];
}

/** The names an option holds: its text, or each text of its list. */
function namesIn(value: unknown): string[] {
	if (typeof value === "string") return [value];
	return Array.isArray(value) ? value.filter((name) => typeof name === "string") : [];
}

/** The entries an option names, as their own ids; a name the query does not have is left out. */
export function chosen(display: Display, query: StoredQuery | undefined, name: string): EntryId[] {
	return namesIn(display[name]).flatMap((entry) => {
		const id = ownId(query, entry);
		return id === undefined ? [] : [id];
	});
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

/** The display with one entry of a several-entry option ticked or unticked, kept in query order. */
export function toggleEntry(
	display: Display,
	query: StoredQuery | undefined,
	change: { name: string; entry: EntryId; on: boolean },
): Display {
	const rule = RULES[change.name];
	if (rule === undefined || !("names" in rule)) return display;
	const picked = new Set(chosen(display, query, change.name));
	if (change.on) picked.add(change.entry);
	else picked.delete(change.entry);
	return setOption(
		display,
		change.name,
		entriesFor(rule.names, query).filter((id) => picked.has(id)),
	);
}

/**
 * Whether a one-entry option, left unset, has the tile pick for itself (a number's main figure,
 * a list row's title and number) rather than show nothing there.
 */
export const choosesItself = (name: string) => ["value", "title", "meta"].includes(name);

/** A query before and after a change, and the kind the widget has after it. */
export type Fit = { kind: string; before: StoredQuery | undefined; after: StoredQuery | undefined };

/**
 * A name kept across a change: as it was while it still means the same entry, as that entry's
 * own id when an alias now means another, and none when the entry is gone or may not be named.
 */
function keptName(name: string, names: Names, fit: Fit): string | undefined {
	const was = ownId(fit.before, name);
	if (was === undefined || !entriesFor(names, fit.after).includes(was)) return undefined;
	return ownId(fit.after, name) === was ? name : was;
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
 * One option after a change, or none to drop it. Only an option the builder edits is touched:
 * dropped when the kind does not take it, and narrowed to the entries still there when it names
 * some, dropped once none are left.
 */
function fitted(name: string, value: unknown, fit: Fit): [string, unknown][] {
	const rule = RULES[name];
	// Comparisons open from a table's groups: with no group left the server refuses them.
	if (name === "comparisons" && (fit.after?.dimensions ?? []).length === 0) return [];
	if (rule === undefined) return [[name, value]];
	if (!editedOptions(fit.kind).includes(name)) return [];
	if (!("names" in rule)) return [[name, value]];
	const kept = keptNames(value, rule.names, fit);
	return isDefault(kept) && !isDefault(value) ? [] : [[name, kept]];
}

/**
 * The display after the query or the kind changed: an option that names an entry the query no
 * longer has, or that the kind does not take, is dropped, so the builder never offers to save a
 * display the server would refuse. What the builder does not edit (a host's own option, colours,
 * comparisons) stays exactly as it was, but for comparisons on a query that groups by nothing.
 */
export function pruned(display: Display, fit: Fit): Display {
	return Object.fromEntries(
		Object.entries(display).flatMap(([name, value]) => fitted(name, value, fit)),
	);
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
