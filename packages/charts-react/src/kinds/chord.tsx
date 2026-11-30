import { chordChart } from "@derive-to/dashboards-charts";
import type { TileRendererProps } from "@derive-to/dashboards-react";
import { linksPlanner } from "../plan-links";
import { planner } from "../plan-of";
import { Tile } from "../tiles";

// A chord tile: among a few things, how much moved from each to each other, as a ring of pieces
// joined by ribbons, one each way.

/** What a chord tile draws of its answer. */
export const chordPlan = planner(
	"chord",
	linksPlanner(
		"chord",
		({ data, measure }) =>
			(env) =>
				chordChart(data, { measure }, env),
	),
);

/** How much moved among a few things, each to each other; a click on a ribbon opens its row. */
export const ChordTile = (props: TileRendererProps) => <Tile props={props} plan={chordPlan} />;
