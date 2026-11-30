import type { TileRendererProps } from "@derive-to/dashboards-react";
import { planner } from "../plan-of";
import { spreadPlan } from "../plan-spread";
import { Tile } from "../tiles";

// A density tile: how a value is spread over many records, a curve for each group.

/** What a density tile draws of its answer. */
export const densityPlan = planner("density", spreadPlan);

/** How a value is spread over many records, a curve for each group; a band opens nothing. */
export const DensityTile = (props: TileRendererProps) => <Tile props={props} plan={densityPlan} />;
