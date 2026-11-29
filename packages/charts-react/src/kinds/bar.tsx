import type { TileRendererProps } from "@derive-to/dashboards-react";
import { COLUMNS } from "../columns-picture";
import { byCategory, leveled } from "../plan-bars";
import { overTime } from "../plan-time";
import { Tile } from "../tiles";

// A bar tile: columns over time, shaded by value when the widget asks; by category, ranked
// bars, read against a tick, a goal or a level, with their names inside when it asks.

/** What a bar tile draws of its answer, the level it names read out of the answer first. */
export const barPlan = leveled(
	"bar",
	(props, drawn, from) =>
		overTime(props, drawn, COLUMNS, from) ?? byCategory(props, drawn, "bar", from),
);

/** Values over time as columns; by category, ranked bars, each with a tick where the widget names what it is read against. */
export const BarTile = (props: TileRendererProps) => <Tile props={props} plan={barPlan} />;
