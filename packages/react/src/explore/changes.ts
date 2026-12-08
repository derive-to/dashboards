import type { Widget } from "@derive-to/dashboards-core";
import { type BuilderState, emptyBuilder } from "../builder/base";

/**
 * A chart the host offers to start from, opened as a question: as a link opens it, but its title
 * follows the question. It reads as the host named it until the question changes, then as the
 * question does: a start is where a question begins, not a chart with a name to keep.
 */
export function startFrom(widget: Widget, startRange?: BuilderState["startRange"]): BuilderState {
	const state = emptyBuilder(widget, startRange);
	return state.query === undefined ? state : { ...state, titleSet: false };
}
