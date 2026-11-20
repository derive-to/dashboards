import { lineChart } from "@derive-to/dashboards-charts";
import type { TileRendererProps } from "@derive-to/dashboards-react";
import { byCategory } from "../plan-bars";
import { planner } from "../plan-of";
import { type OverTime, overTime } from "../plan-time";
import { Tile } from "../tiles";

// A line tile: lines over time; by category, bars in the answer's order.

/** Lines over time, each series on the first unit's axis. */
export const LINES: OverTime = {
	picture: () => ({ drew: "line", draw: (table, env) => lineChart(table, {}, env) }),
};

/** What a line tile draws of its answer. */
export const linePlan = planner(
	"line",
	(props, drawn, from) =>
		overTime(props, drawn, LINES, from) ?? byCategory(props, drawn, "line", from),
);

/** Values over time as lines; by category, bars in the answer's order. */
export const LineTile = (props: TileRendererProps) => <Tile props={props} plan={linePlan} />;
