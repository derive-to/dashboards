import type { TileRendererProps } from "@derive-to/dashboards-react";
import { pointsPlanner } from "../plan-points";
import { Tile } from "../tiles";

// A scatter tile: one dot for each record, placed by two values, so a reader sees how they move
// together and which records stand apart.

/** What a scatter tile draws of its answer. */
export const scatterPlan = pointsPlanner;

/** One dot for each record, placed by two values; a click on a dot opens its row. */
export const ScatterTile = (props: TileRendererProps) => <Tile props={props} plan={scatterPlan} />;
