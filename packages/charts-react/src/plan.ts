import type { TileRendererProps } from "@derive-to/dashboards-react";
import { areaPlan } from "./kinds/area";
import { barPlan } from "./kinds/bar";
import { funnelPlan } from "./kinds/funnel";
import { heatmapPlan } from "./kinds/heatmap";
import { linePlan } from "./kinds/line";
import { multiplesPlan } from "./kinds/multiples";
import type { Planner } from "./plan-of";
import type { Kind, Plan } from "./plan-parts";

export type { Kind, Plan } from "./plan-parts";
export { rowOf } from "./plan-parts";

// What a chart tile draws of its answer, and what it leaves to the table, by kind. Over time, a
// line tile draws lines, a bar tile columns, an area tile a stacked area and a multiples tile a
// small chart per series, each of the series read on the first unit's axis. By category, each
// of those draws bars of one value per category. A heatmap tile draws one value by two fields,
// a funnel tile steps in order. What is not drawn is named under the chart, never silently
// dropped. The chart decides the order it draws in; a hover stop finds its point by its key,
// never its place, and a stop's item its series by the item's key or the stop's own.
//
// Each kind plans itself in `kinds/*.tsx`, and a tile imports only its own kind. This table of
// every kind is for what asks by kind: the laws, which draw every kind of every answer.

const PLANNERS: Record<Kind, Planner> = {
	line: linePlan,
	bar: barPlan,
	area: areaPlan,
	multiples: multiplesPlan,
	heatmap: heatmapPlan,
	funnel: funnelPlan,
};

/** How a tile of a kind is drawn. */
export const planOf = (props: TileRendererProps, kind: Kind): Plan | undefined =>
	PLANNERS[kind](props);
