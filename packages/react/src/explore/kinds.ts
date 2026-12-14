import type { StoredQuery } from "@derive-to/dashboards-core";
import { type BuilderState, setKind } from "../builder/base";
import { needOf } from "../builder/kind-needs";
import type { Meta } from "../builder/labels";

// The kinds Explore offers to draw a question as: only those that draw it without asking for
// anything more (`needOf` is nothing), the usual ones for its shape first. A question of one
// measure with no grain and no group is one number, and is drawn as one. Several measures with
// neither are several numbers: a table says each with its name, where a number tile draws one.

/** The usual kinds first, for each shape of question. */
function usual(query: StoredQuery): readonly string[] {
	const timed = query.time?.grain !== undefined;
	const split = (query.dimensions ?? []).length > 0;
	if (timed && !split && query.measures.length < 2) return ["line", "area", "bar"];
	if (timed) return ["line", "area", "multiples"];
	return ["bar", "parts", "list"];
}

/** Whether a question is in total: no grain to run along, no field to split by. */
const inTotal = (query: StoredQuery) =>
	query.time?.grain === undefined && (query.dimensions ?? []).length === 0;

/** Whether a question is one number: one measure, in total. */
export const isOneNumber = (query: StoredQuery) => query.measures.length === 1 && inTotal(query);

/** Whether a question is several numbers: more than one measure, in total. */
export const isSeveralNumbers = (query: StoredQuery) => query.measures.length > 1 && inTotal(query);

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
 * (`kindSet` false). A kind that still fits is kept, and so is a table, but for one number: a
 * table of one cell says no more than the number, and has no way back to a chart. Several
 * numbers in total, and a question no kind fits, are a table.
 */
export function fitDrawn(
	meta: Meta,
	before: BuilderState,
	next: BuilderState,
	kinds: readonly string[],
): BuilderState {
	const query = next.query;
	if ((query === before.query && next.kind === before.kind) || query === undefined) return next;
	const offered = kindsFor(query, kinds);
	const kept = next.kind === "table" ? !isOneNumber(query) : offered.includes(next.kind);
	if (kept) return next;
	const first = isSeveralNumbers(query) ? "table" : (offered[0] ?? "table");
	return { ...setKind(meta, next, first), kindSet: false };
}
