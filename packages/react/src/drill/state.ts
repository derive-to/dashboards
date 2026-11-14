import type { AnswerDrill, DrillOrigin, DrillState, DrillView } from "@derive-to/dashboards-core";

/** Whether a change to the drill is a step a Back button should undo (`push`) or not (`replace`). */
export type DrillHistory = "push" | "replace";

/** How a drill tells its host its next state: undefined when it closed. */
export type DrillChange = (next: DrillState | undefined, history: DrillHistory) => void;

/** The view a fresh step opens on: the server picks it by its rules (Breakdown with no field). */
const FIRST: DrillView = { by: "breakdown" };

/**
 * A drill's state from a click on an answer: its origin, the line clicked, the execution the
 * answer ran under, and the clicked row's sealed selection (none for the whole tile). Undefined
 * when the answer does not drill, or the row does not.
 */
export function drillFrom(
	origin: DrillOrigin,
	drill: AnswerDrill | undefined,
	row?: number,
	entry?: string,
): DrillState | undefined {
	if (drill === undefined) return undefined;
	const selection = row === undefined ? undefined : drill.selections[row];
	if (row !== undefined && (selection === undefined || selection === null)) return undefined;
	return {
		origin,
		...(entry === undefined ? {} : { entry }),
		execution: drill.execution,
		path: selection === undefined || selection === null ? [] : [selection],
		view: FIRST,
	};
}

/** One step deeper: a row of a Breakdown or Over time clicked. */
export const deeper = (state: DrillState, selection: string): DrillState => ({
	...state,
	path: [...state.path, selection],
	view: FIRST,
});

/** The drill at an earlier step, as a breadcrumb opens it. */
export const upTo = (state: DrillState, steps: number): DrillState => ({
	...state,
	path: state.path.slice(0, steps),
	view: FIRST,
});

/** A key that names a drill's state exactly, for caching its answer. */
export const drillKey = (state: DrillState) => JSON.stringify(state);
