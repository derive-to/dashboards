import { loomChart } from "@derive-to/dashboards-charts";
import type { TileRendererProps } from "@derive-to/dashboards-react";
import { linksPlanner, loomSides } from "../plan-links";
import { planner } from "../plan-of";
import { Tile } from "../tiles";

// A loom tile: from each of these, how much went to each of those, in one step, as two half
// rings joined by ribbons, each side named by the widget's word or its field's name.

/** What a loom tile draws of its answer. */
export const loomPlan = planner(
	"loom",
	linksPlanner("loom", (read, props) => {
		const options = { measure: read.measure, ...loomSides(props, read) };
		return (env) => loomChart(read.data, options, env);
	}),
);

/** How much went from each thing to each, in one step; a click on a ribbon opens its row. */
export const LoomTile = (props: TileRendererProps) => <Tile props={props} plan={loomPlan} />;
