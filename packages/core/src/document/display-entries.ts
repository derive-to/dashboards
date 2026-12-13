import { entryAliases, entryNamed } from "../query/to-wire";
import type { EntryId, StoredQuery } from "../query/types";
import type { Issue } from "../types/primitives";
import { canonical } from "../value/canonical";
import type { Widget } from "./types";

// The options that name a value of the widget's own query (which entry a number shows, which
// columns of a table draw a bar). A name that is no value of the query does nothing when the
// tile is drawn, so it is refused where the display is checked, with the names it could be.

/** The options of each kind that name values of the widget's query. */
const NAMES_VALUES: Readonly<Record<string, readonly string[]>> = {
	number: ["value", "secondary", "target"],
	table: ["bars", "heat", "dots", "parts", "trend", "change"],
	bar: ["against", "around"],
	line: ["around", "between"],
	scatter: ["across", "up"],
	interval: ["low", "high", "reference"],
};

/** The options of a kind that name values; none for a host's own kind. */
const valueOptions = (kind: string): readonly string[] =>
	Object.hasOwn(NAMES_VALUES, kind) ? (NAMES_VALUES[kind] ?? []) : [];

/** Whether an option of a kind names values of the widget's query: a measure or a calc. */
export const namesValues = (kind: string, option: string) => valueOptions(kind).includes(option);

/** The names an option holds: its text, or each text of its list; none for a value of another type, which its type check refuses. */
function namesIn(value: unknown): string[] {
	if (typeof value === "string") return [value];
	return Array.isArray(value) ? value.filter((name) => typeof name === "string") : [];
}

/** The values of a widget's query: whether a name names one, and the names that do. */
type Values = { has: (name: string) => boolean; names: readonly string[] };

/**
 * The entries of a query an option's value names, by their own ids, in the order named; a name
 * the query does not have is left out. Names are read by `entryNamed`.
 */
export function entriesNamed(query: StoredQuery | undefined, value: unknown): EntryId[] {
	if (query === undefined) return [];
	return namesIn(value).flatMap((name) => entryNamed(query, name) ?? []);
}

/** Save the selected values by identity, independent of their column positions on replay. */
export function bindDisplay(widget: Widget) {
	const display = { ...widget.display };
	for (const option of valueOptions(widget.kind)) {
		const value = display[option];
		if (value === undefined) continue;
		const ids = entriesNamed(widget.queries["main"], value);
		if (ids.length > 0 && ids.length === namesIn(value).length)
			display[option] = Array.isArray(value) ? ids : ids[0];
	}
	return display;
}

/** Same written option, different entries after replacing the main query. */
export function displacedEntries(before: Widget, after: Widget) {
	const was = before.queries["main"];
	const now = after.queries["main"];
	if (!was || !now || was === now) return [];
	return valueOptions(after.kind).flatMap((option) => {
		if (!namesValues(before.kind, option)) return [];
		const value = after.display?.[option];
		if (value === undefined || canonical(value) !== canonical(before.display?.[option] ?? null))
			return [];
		const ids = entriesNamed(was, value);
		if (
			ids.length !== namesIn(value).length ||
			canonical(ids) === canonical(entriesNamed(now, value))
		)
			return [];
		const available = entryAliases(now);
		const kept = ids.every((id) => available.has(id));
		return [{ option, kept, value: Array.isArray(value) ? ids : ids[0] }];
	});
}

/**
 * The names a display may give a value of the widget's query: each measure and calc by its
 * own id, and by the id its column has in an answer (m1, c1). A name is read as `entryNamed`
 * reads it, so a group whose own id is "m1" is that group, and no value.
 */
function valuesOf(widget: Widget): Values | undefined {
	const query = widget.queries["main"];
	if (query === undefined) return undefined;
	const ids = [...query.measures, ...(query.calc ?? [])].map((entry) => entry.id);
	const aliases = entryAliases(query);
	const answered = ids.flatMap((id) => aliases.get(id) ?? []);
	return {
		has: (name) => ids.includes(entryNamed(query, name) ?? ""),
		names: [...new Set([...ids, ...answered])],
	};
}

/**
 * What a widget's display names that its query does not have: each option that names a value
 * (a number's `value`, `secondary` and `target`, a table's `bars`, `heat`, `dots`, `parts`, `trend` and `change`) with a name that is no
 * measure or calc of the widget's main query, at the option's path. None for a kind with no
 * such option, a widget with no main query, or a display that is not an object.
 */
export function displayEntryIssues(widget: Widget, path: Issue["path"]): Issue[] {
	const known = valuesOf(widget);
	const display: unknown = widget.display;
	if (known === undefined || typeof display !== "object" || display === null) return [];
	const options = valueOptions(widget.kind);
	const held: Readonly<Record<string, unknown>> = { ...display };
	return options.flatMap((option) =>
		namesIn(held[option])
			.filter((name) => !known.has(name))
			.map((name) => ({
				code: "DISPLAY_INVALID" as const,
				message: `A ${widget.kind}'s ${option} names "${name}", which is not a value of its query. Its values are: ${known.names.join(", ")}.`,
				path: [...path, option],
			})),
	);
}

/**
 * The options of a widget's display that name what is no value of its query, each by its name
 * once: what an editor drops before it saves, so it never saves a display this check refuses.
 */
export const refusedDisplayOptions = (widget: Widget): string[] => [
	...new Set(displayEntryIssues(widget, []).map((issue) => String(issue.path[0]))),
];
