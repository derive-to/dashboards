import type { TileRendererProps } from "@derive-to/dashboards-react";
import { COLUMNS } from "../columns-picture";
import { byCategory } from "../plan-bars";
import { planner } from "../plan-of";
import { overTime } from "../plan-time";
import { Tile } from "../tiles";

// A bar tile: columns over time; by category, ranked bars.

/** What a bar tile draws of its answer. */
export const barPlan = planner(
	"bar",
	(props, drawn, from) =>
		overTime(props, drawn, COLUMNS, from) ?? byCategory(props, drawn, "bar", from),
);

/** Values over time as columns; by category, ranked bars, each with a tick where the widget names what it is read against. */
export const BarTile = (props: TileRendererProps) => <Tile props={props} plan={barPlan} />;
