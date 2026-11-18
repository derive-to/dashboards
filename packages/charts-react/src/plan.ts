import type { HoverItem, HoverStop } from "@derive-to/dashboards-charts";
import { displayOf } from "@derive-to/dashboards-core";
import { type TileRendererProps, toSeries } from "@derive-to/dashboards-react";
import { byCategory } from "./plan-bars";
import { funnelPlan } from "./plan-funnel";
import { gridPlan } from "./plan-grid";
import type { Kind, Plan } from "./plan-parts";
import { overTime } from "./plan-time";

export type { Kind, Plan } from "./plan-parts";

// What a chart tile draws of its answer, and what it leaves to the table. Over time, a line
// tile draws lines, a bar tile columns, an area tile a stacked area and a multiples tile a
// small chart per series, each of the series read on the first unit's axis. By category, each
// of those draws bars of one value per category. A heatmap tile draws one value by two fields,
// a funnel tile steps in order. What is not drawn is named under the chart, never silently
// dropped. The chart decides the order it draws in; a hover stop finds its point by its key,
// never its place, and a stop's item its series by the item's key or the stop's own.

/**
 * How a tile is drawn, by its kind. A widget's own colours are read once, by series label, as
 * the dashboards' other tiles read them.
 */
export function planOf(props: TileRendererProps, kind: Kind): Plan | undefined {
	const drawn = toSeries(props.answer, props, props.slots);
	const colors =
		kind === "heatmap" || kind === "funnel"
			? undefined
			: displayOf(kind, props.widget.display).colors;
	const from = { answer: props.answer, format: props, colors };
	if (kind === "heatmap") return gridPlan(props, drawn, from);
	if (kind === "funnel") return funnelPlan(props, drawn, from);
	return overTime(props, drawn, kind, from) ?? byCategory(props, drawn, kind, from);
}

/**
 * The row an item of a stop opens, with the series it is a value of: that series' row at the
 * stop's point; none for an item no one row stands behind.
 */
export function rowOf(plan: Plan, stop: HoverStop, item: HoverItem) {
	const point = plan.pointOf(stop);
	const series = plan.seriesOf?.(item, stop);
	const row =
		point === undefined || series === undefined ? undefined : plan.drawn.rowAt(point, series.key);
	return row === undefined || series === undefined ? undefined : { row, series };
}
