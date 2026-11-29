import type { TileRendererProps } from "@derive-to/dashboards-react";
import { planner } from "../plan-of";
import { pairsPlan } from "../plan-pairs";
import { Tile } from "../tiles";

// A slope tile: who moved up the order between two moments, and who moved down.

/** What a slope tile draws of its answer. */
export const slopePlan = planner("slope", pairsPlan);

/** The order then and the order now, a line a row between its places; a click on a row opens it. */
export const SlopeTile = (props: TileRendererProps) => <Tile props={props} plan={slopePlan} />;
