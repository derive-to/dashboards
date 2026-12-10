import type { Primitive } from "../types/primitives";
import type { WireFilter } from "./filter";
import type { Control, DateRange, Picks, SourceFilters } from "./types";

/**
 * The most a filter a viewer writes (a `filters` pick) may hold: sources it names, conditions
 * in all, and nesting. A host's filter bar writes a few conditions a level or two deep; these
 * leave room for that many times over, and bound the work one pick can ask of a request.
 */
export const WRITTEN_FILTER_LIMITS = { sources: 20, conditions: 200, depth: 12 } as const;

/**
 * The nodes a written filter within the limits may hold at most: each condition with a group or
 * `not` around it at every level, so no pick within the stated limits is refused by its shape.
 */
const MOST_NODES = WRITTEN_FILTER_LIMITS.conditions * WRITTEN_FILTER_LIMITS.depth;

/** A value's own property, read without trusting its shape. */
const own = (node: unknown, key: string): unknown =>
	typeof node === "object" && node !== null && Object.hasOwn(node, key)
		? (Object.getOwnPropertyDescriptor(node, key)?.value as unknown)
		: undefined;

/** The filters a node holds, as sent: none for a condition (or anything not a filter). */
function childrenOf(node: unknown): readonly unknown[] {
	for (const group of ["all", "any"]) {
		const parts = own(node, group);
		if (Array.isArray(parts)) return parts;
	}
	const not = own(node, "not");
	if (not !== undefined) return [not];
	const where = own(own(node, "some") ?? own(node, "none"), "where");
	return where === undefined ? [] : [where];
}

/**
 * Whether a filter as sent, before it is read as one, nests within the depth limit and holds
 * within the most nodes: walked without recursion, and stopped at the first past either, so
 * no pick costs more to refuse than one within the limits costs to read.
 */
export function writtenWithinBounds(sent: unknown): boolean {
	const stack: [unknown, number][] = [[sent, 1]];
	let nodes = 0;
	for (let next = stack.pop(); next !== undefined; next = stack.pop()) {
		const [node, depth] = next;
		nodes++;
		if (depth > WRITTEN_FILTER_LIMITS.depth || nodes > MOST_NODES) return false;
		for (const child of childrenOf(node)) stack.push([child, depth + 1]);
	}
	return true;
}

/** A filter's conditions and how deep it nests, stopping once past the limits. */
function sizeOf(filter: WireFilter, depth: number): { conditions: number; depth: number } {
	if (depth > WRITTEN_FILTER_LIMITS.depth) return { conditions: 0, depth };
	const parts =
		"all" in filter
			? filter.all
			: "any" in filter
				? filter.any
				: "not" in filter
					? [filter.not]
					: "some" in filter
						? [filter.some.where]
						: "none" in filter
							? [filter.none.where]
							: undefined;
	if (parts === undefined) return { conditions: 1, depth };
	const inner = parts.map((part) => sizeOf(part, depth + 1));
	return {
		conditions: inner.reduce((sum, s) => sum + s.conditions, 0),
		depth: Math.max(depth, ...inner.map((s) => s.depth)),
	};
}

/** Whether a filter names a viewer's own value (`viewer`) anywhere: a viewer writes values only. */
const namesViewer = (filter: WireFilter): boolean => {
	if ("all" in filter) return filter.all.some(namesViewer);
	if ("any" in filter) return filter.any.some(namesViewer);
	if ("not" in filter) return namesViewer(filter.not);
	if ("some" in filter) return namesViewer(filter.some.where);
	if ("none" in filter) return namesViewer(filter.none.where);
	return "viewer" in filter;
};

/**
 * Why a filter a viewer writes for each source is refused, or undefined when it is not: it
 * holds values only (a viewer reference would be bound to the server's record of them, and
 * read back), and stays within `WRITTEN_FILTER_LIMITS`.
 */
export function writtenProblem(
	id: string,
	bySource: SourceFilters["bySource"],
): string | undefined {
	const entries = Object.values(bySource);
	const { sources, conditions, depth } = WRITTEN_FILTER_LIMITS;
	if (entries.length > sources)
		return `The pick for "${id}" filters more than ${String(sources)} sources.`;
	if (entries.some((f) => namesViewer(f)))
		return `The pick for "${id}" names a viewer's value; a filter pick holds values only.`;
	const sizes = entries.map((f) => sizeOf(f, 1));
	if (sizes.some((s) => s.depth > depth))
		return `The pick for "${id}" nests deeper than ${String(depth)} levels.`;
	if (sizes.reduce((sum, s) => sum + s.conditions, 0) > conditions)
		return `The pick for "${id}" holds more than ${String(conditions)} conditions.`;
	return undefined;
}

/** Whether a pick is a date range: the last N units, or from and to. */
export function isDateRange(pick: Picks[string]): pick is DateRange {
	return typeof pick === "object" && pick !== null && ("last" in pick || "from" in pick);
}

/** Whether a pick is a filter's: an operator and its values. */
export function isValuePick(
	pick: Picks[string] | undefined,
): pick is Extract<Picks[string], { values: readonly Primitive[] }> {
	return typeof pick === "object" && pick !== null && "values" in pick;
}

/** Whether a pick is a filter for each source: a `filters` control's. */
export function isSourceFilters(pick: Picks[string] | undefined): pick is SourceFilters {
	return typeof pick === "object" && pick !== null && "bySource" in pick;
}

/** Whether a filter pick fits its filter: one of its operators, its own values, one unless multi. */
function filterFits(
	control: Extract<Control, { kind: "filter" }>,
	pick: { op: string; values: readonly Primitive[] },
): boolean {
	if (!control.ops.some((op) => op === pick.op)) return false;
	// "Is empty" and "is not empty" take no values: the leaf tests null itself.
	if (pick.op === "set" || pick.op === "notSet") return pick.values.length === 0;
	const allowed = Array.isArray(control.values) ? control.values : undefined;
	const inList = allowed === undefined || pick.values.every((v) => allowed.includes(v));
	const count = pick.values.length > 0 && (control.multi || pick.values.length === 1);
	return inList && count;
}

/**
 * Why a viewer's pick does not fit its control, or undefined when it does: the one rule the
 * tiles and a shared link both apply. A filter takes values with one of its operators, from
 * its own list when it has one, at least one value (none for set and notSet, which test null),
 * and only one unless it is multi; a date range control takes a range.
 */
export function pickProblem(control: Control, pick: Picks[string]): string | undefined {
	if (control.kind === "date_range")
		return isDateRange(pick) ? undefined : `The pick for "${control.id}" is not a date range.`;
	if (control.kind === "filters")
		return isSourceFilters(pick)
			? writtenProblem(control.id, pick.bySource)
			: `The pick for "${control.id}" is not a filter for each source.`;
	if (typeof pick !== "object" || pick === null || !("op" in pick))
		return `The pick for "${control.id}" is not a filter.`;
	return filterFits(control, pick)
		? undefined
		: `The pick for "${control.id}" is not one the control allows.`;
}
