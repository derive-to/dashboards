import type { AnswerDrill, DrillOrigin, DrillState, DrillView } from "@derive-to/dashboards-core";

/** Whether a change to the drill is a step a Back button should undo (`push`) or not (`replace`). */
export type DrillHistory = "push" | "replace";

/** How a drill tells its host its next state: undefined when it closed. */
export type DrillChange = (next: DrillState | undefined, history: DrillHistory) => void;

/** The view a fresh step opens on: the server picks it by its rules (Breakdown with no field). */
const FIRST: DrillView = { by: "breakdown" };

/**
 * A drill's state from a click on an answer: its origin, the line clicked, the execution the
 * answer ran under, and the clicked row's sealed selection (none for the whole tile; a row of
 * the comparison period by `{ previous: i }`). Undefined when the answer does not drill, or the
 * row does not.
 */
export function drillFrom(
	origin: DrillOrigin,
	drill: AnswerDrill | undefined,
	row?: number | { previous: number },
	entry?: string,
): DrillState | undefined {
	if (drill === undefined) return undefined;
	const path = row === undefined ? [] : selectionOf(drill, row);
	if (path === undefined) return undefined;
	return {
		origin,
		...(entry === undefined ? {} : { entry }),
		execution: drill.execution,
		path,
		view: FIRST,
	};
}

/** A row's selection as a path of one, or undefined when the row does not drill. */
function selectionOf(drill: AnswerDrill, row: number | { previous: number }) {
	const selection =
		typeof row === "number" ? drill.selections[row] : drill.previous?.[row.previous];
	return selection === undefined || selection === null ? undefined : [selection];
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

/** A key that names a drill's state exactly, for caching its answer. */
export const drillKey = (state: DrillState) => JSON.stringify(state);
