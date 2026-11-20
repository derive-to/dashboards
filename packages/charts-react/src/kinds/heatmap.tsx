import type { TileRendererProps } from "@derive-to/dashboards-react";
import { gridPlan } from "../plan-grid";
import { planner } from "../plan-of";
import { Tile } from "../tiles";

// A heatmap tile: one value by two fields, each cell shaded by its value.

/** What a heatmap tile draws of its answer. */
export const heatmapPlan = planner("heatmap", gridPlan);

/** One value by two fields, each cell shaded by its value. */
export const HeatmapTile = (props: TileRendererProps) => <Tile props={props} plan={heatmapPlan} />;
