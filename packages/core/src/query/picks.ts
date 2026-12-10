import type { Primitive } from "../types/primitives";
import type { WireFilter } from "./filter";
import type { Control, DateRange, Picks, SourceFilters } from "./types";

/**
 * The most a filter a viewer writes (a `filters` pick) may hold: sources it names, conditions
 * in all, and nesting. A host's filter bar writes a few conditions a level or two deep; these
 * leave room for that many times over, and bound the work one pick can ask of a request.
 */
export const WRITTEN_FILTER_LIMITS = { sources: 20, conditions: 200, depth: 12 } as const;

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
