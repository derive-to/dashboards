import type { TileRendererProps } from "@derive-to/dashboards-react";
import { planner } from "../plan-of";
import { spansPlan } from "../plan-spans";
import { Tile } from "../tiles";

// An interval tile: each estimate as a dot on the span from its low to its high.

/** What an interval tile draws of its answer. */
export const intervalPlan = planner("interval", spansPlan);

/** Each estimate on its interval, judged by a line when it has one; a click on a row opens it. */
export const IntervalTile = (props: TileRendererProps) => (
	<Tile props={props} plan={intervalPlan} />
);
