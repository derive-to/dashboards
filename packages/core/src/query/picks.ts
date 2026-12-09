import type { Primitive } from "../types/primitives";
import type { Control, DateRange, Picks, SourceFilters } from "./types";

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
			? undefined
			: `The pick for "${control.id}" is not a filter for each source.`;
	if (typeof pick !== "object" || pick === null || !("op" in pick))
		return `The pick for "${control.id}" is not a filter.`;
	return filterFits(control, pick)
		? undefined
		: `The pick for "${control.id}" is not one the control allows.`;
}
