import type { Widget } from "@derive-to/dashboards-core";
import { type BuilderState, emptyBuilder } from "../builder/base";
import { fittingTitle, type Meta } from "../builder/labels";

/**
 * A chart the host offers to start from, opened as a question: as a link opens it, with its title
 * following the question where the chart's title is the one the question gives.
 */
export function startFrom(meta: Meta, widget: Widget, startRange?: BuilderState["startRange"]) {
	const state = emptyBuilder(widget, startRange);
	const follows = state.query !== undefined && fittingTitle(meta, state.query) === widget.title;
	return follows ? { ...state, titleSet: false } : state;
}
