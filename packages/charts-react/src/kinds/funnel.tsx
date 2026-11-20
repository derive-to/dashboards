import type { TileRendererProps } from "@derive-to/dashboards-react";
import { funnelPlan as stepsPlan } from "../plan-funnel";
import { planner } from "../plan-of";
import { Tile } from "../tiles";

// A funnel tile: steps in order, each read against the first and the one before it.

/** What a funnel tile draws of its answer. */
export const funnelPlan = planner("funnel", stepsPlan);

/** Steps in order, each read against the first and the one before it. */
export const FunnelTile = (props: TileRendererProps) => <Tile props={props} plan={funnelPlan} />;
