import type { TileRendererProps } from "@derive-to/dashboards-react";
import { planner } from "../plan-of";
import { wholePlan } from "../plan-whole";
import { Tile } from "../tiles";

// A parts tile: what a whole is made of, as one bar of parts, each named over it or under it.

/** What a parts tile draws of its answer. */
export const partsPlan = planner("parts", wholePlan);

/** What a whole is made of, as one bar of parts; a click on a part opens its row. */
export const PartsTile = (props: TileRendererProps) => <Tile props={props} plan={partsPlan} />;
