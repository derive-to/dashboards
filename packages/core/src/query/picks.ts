import type { Primitive } from "../types/primitives";
import type { Control, DateRange, Picks } from "./types";

/** Whether a pick is a date range: the last N units, or from and to. */
export function isDateRange(pick: Picks[string]): pick is DateRange {
	return typeof pick === "object" && pick !== null && ("last" in pick || "from" in pick);
}

/** Whether a filter pick fits its filter: one of its operators, its own values, one unless multi. */
function filterFits(
	control: Extract<Control, { kind: "filter" }>,
	pick: { op: string; values: readonly Primitive[] },
): boolean {
	const allowed = Array.isArray(control.values) ? control.values : undefined;
	const inList = allowed === undefined || pick.values.every((v) => allowed.includes(v));
	const count = pick.values.length > 0 && (control.multi || pick.values.length === 1);
	return control.ops.some((op) => op === pick.op) && inList && count;
}

/**
 * Why a viewer's pick does not fit its control, or undefined when it does: the one rule the
 * tiles and a shared link both apply. A filter takes values with one of its operators, from
 * its own list when it has one, at least one value, and only one unless it is multi; a date
 * range control takes a range; any other control takes no pick yet.
 */
export function pickProblem(control: Control, pick: Picks[string]): string | undefined {
	if (control.kind === "date_range")
		return isDateRange(pick) ? undefined : `The pick for "${control.id}" is not a date range.`;
	if (control.kind !== "filter") return `The control "${control.id}" takes no pick yet.`;
	if (typeof pick !== "object" || pick === null || !("op" in pick))
		return `The pick for "${control.id}" is not a filter.`;
	return filterFits(control, pick)
		? undefined
		: `The pick for "${control.id}" is not one the control allows.`;
}
