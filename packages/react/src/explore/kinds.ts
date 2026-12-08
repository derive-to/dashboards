import type { StoredQuery } from "@derive-to/dashboards-core";
import { type BuilderState, setKind } from "../builder/base";
import { needOf } from "../builder/kind-needs";
import type { Meta } from "../builder/labels";

// The kinds Explore offers to draw a question as: only those that draw it without asking for
// anything more (`needOf` is nothing), the usual ones for its shape first. A question with no
// grain and no group is one number, and is drawn as one.

/** The usual kinds first, for each shape of question. */
function usual(query: StoredQuery): readonly string[] {
	const timed = query.time?.grain !== undefined;
	const split = (query.dimensions ?? []).length > 0;
	if (timed && !split && query.measures.length < 2) return ["line", "area", "bar"];
	if (timed) return ["line", "area", "multiples"];
	return ["bar", "parts", "list"];
}

/** Whether a question is one number: no grain to run along, no field to split by. */
export const isOneNumber = (query: StoredQuery) =>
	query.time?.grain === undefined && (query.dimensions ?? []).length === 0;

/**
 * The kinds offered for a question, of `kinds`, the kinds the provider draws: `["number"]` for
 * one number; else every kind but the number and the table that draws it without asking for
 * more, the usual ones for its shape first, then the rest in the provider's order. None before
 * a question.
 */
export function kindsFor(query: StoredQuery | undefined, kinds: readonly string[]): string[] {
	if (query === undefined) return [];
	if (isOneNumber(query)) return ["number"];
	const fits = kinds.filter(
		(k) => k !== "number" && k !== "table" && needOf(k, query) === undefined,
	);
	const first = usual(query).filter((k) => fits.includes(k));
	return [...first, ...fits.filter((k) => !first.includes(k))];
}

/** How many kinds the control shows before "More". */
const SHOWN = 3;

/**
 * The kinds the control draws as segments, and those under "More": the first three, and the
 * kind drawn as a fourth where it is one of the rest.
 */
export function segmentsOf(
	offered: readonly string[],
	drawn: string,
): { shown: string[]; more: string[] } {
	const first = offered.slice(0, SHOWN);
	const rest = offered.slice(SHOWN);
	const extra = rest.includes(drawn) ? [drawn] : [];
	return { shown: [...first, ...extra], more: rest.filter((k) => k !== drawn) };
}

/**
 * The state after a change made through the page (`next`, from `before`): where the kind drawn
 * no longer fits the question, the first kind that does, and the kind follows the question again
 * (`kindSet` false). A table, and a kind that still fits, are kept.
 */
export function fitDrawn(
	meta: Meta,
	before: BuilderState,
	next: BuilderState,
	kinds: readonly string[],
): BuilderState {
	if (next === before || next.query === undefined || next.kind === "table") return next;
	const offered = kindsFor(next.query, kinds);
	const first = offered[0];
	if (offered.includes(next.kind) || first === undefined) return next;
	return { ...setKind(meta, next, first), kindSet: false };
}
