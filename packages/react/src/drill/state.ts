import type {
	AnswerDrill,
	DrillOrigin,
	DrillState,
	DrillView,
	SealedAnswer,
} from "@derive-to/dashboards-core";
import { MAX_DRILL_ROWS } from "@derive-to/dashboards-core";

/** Whether a change to the drill is a step a Back button should undo (`push`) or not (`replace`). */
export type DrillHistory = "push" | "replace";

/** How a drill tells its host its next state: undefined when it closed. */
export type DrillChange = (next: DrillState | undefined, history: DrillHistory) => void;

/**
 * Where a clicked row is: its index in the answer's rows, or in one of the rows sealed beside
 * them: the period before's (`compare.rows`), the whole's (`whole.rows`) or the period
 * before's whole (`compare.whole.rows`).
 */
export type RowPlace =
	| number
	| { previous: number }
	| { whole: number }
	| { previousWhole: number };

/** The view a fresh step opens on: the server picks it by its rules (Breakdown with no field). */
const FIRST: DrillView = { by: "breakdown" };

/**
 * A drill's state from a click on an answer: its origin, the line clicked, the execution the
 * answer ran under, and the clicked row of the sealed answer (none for the whole tile; a row
 * sealed beside the answer's by its `RowPlace`), which the server answers with a sealed path.
 * Undefined when the answer does not drill, or the row does not.
 */
export function drillFrom(
	origin: DrillOrigin,
	drill: AnswerDrill | undefined,
	at: { row?: RowPlace; entry?: string; view?: DrillView } = {},
): DrillState | undefined {
	const path = drill === undefined || at.row === undefined ? [] : pick(drill, at.row);
	if (drill === undefined || path === undefined) return undefined;
	return {
		origin,
		...(at.entry === undefined ? {} : { entry: at.entry }),
		execution: drill.execution,
		path,
		view: at.view ?? FIRST,
	};
}

/** A row of a sealed answer as a path entry, or undefined when the row does not open. */
export function rowEntry(sealed: SealedAnswer | undefined, row: number, previous = false) {
	const closed =
		sealed === undefined ||
		!Number.isInteger(row) ||
		row < 0 ||
		row >= MAX_DRILL_ROWS ||
		sealed.closed?.some((c) => c.row === row) === true;
	return closed ? undefined : `${sealed.answer}#${previous ? "p" : ""}${String(row)}`;
}

/**
 * A row sealed beside the answer's as a path entry: the period before's and its whole's are
 * placed `#p`, the whole's as the answer's own rows are.
 */
function besideEntry(drill: AnswerDrill, row: Exclude<RowPlace, number>) {
	if ("previous" in row) return rowEntry(drill.previous, row.previous, true);
	if ("whole" in row) return rowEntry(drill.whole, row.whole);
	return rowEntry(drill.previousWhole, row.previousWhole, true);
}

/** A row's place in the sealed answer as a path of one, or undefined when the row does not open. */
function pick(drill: AnswerDrill, row: RowPlace) {
	const entry = typeof row === "number" ? rowEntry(drill, row) : besideEntry(drill, row);
	return entry === undefined ? undefined : [entry];
}

/** One step deeper: a row of a Breakdown or Over time clicked; the view it left is kept for Back. */
export const deeper = (state: DrillState, selection: string): DrillState => ({
	...state,
	path: [...state.path, selection],
	view: FIRST,
	views: [...(state.views ?? []), state.view],
});

/** The drill at an earlier step, as a breadcrumb or Back opens it: with the view that step had. */
export function upTo(state: DrillState, steps: number): DrillState {
	const views = state.views ?? [];
	const view = views[steps - 1] ?? FIRST;
	const kept = views.slice(0, Math.max(0, steps - 1));
	const { views: _views, ...rest } = state;
	return {
		...rest,
		path: state.path.slice(0, steps),
		view,
		...(kept.length === 0 ? {} : { views: kept }),
	};
}

/** Another line of the same tile, from a formula's parts: the same path, opened afresh. */
export function onEntry(state: DrillState, entry: string): DrillState {
	const { views: _views, ...rest } = state;
	return { ...rest, entry, view: FIRST };
}

/** Full records and their summary share one read and one accumulated set of pages. */
export function itemFields(state: DrillState, wide: boolean): DrillState {
	if (state.view.by !== "items") return state;
	const { fields: _fields, ...view } = state.view;
	return { ...state, view: wide ? { ...view, fields: true } : view };
}

export const readState = (state: DrillState | undefined) => state && itemFields(state, false);

export const showsFields = (state: DrillState | undefined) =>
	state?.view.by === "items" && state.view.fields === true;

/** A key that names a drill's state exactly, for caching its answer. */
export const drillKey = (state: DrillState) => JSON.stringify(state);

/** A key that names a drill's path, whatever its view: one summary serves every view of it. */
export const pathKey = (state: DrillState) =>
	JSON.stringify([state.origin, state.execution, state.path, state.entry ?? null]);
