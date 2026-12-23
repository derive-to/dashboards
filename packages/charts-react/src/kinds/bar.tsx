import { COLUMNS } from "../columns-picture";
import { byCategory, leveled } from "../plan-bars";
import { everySeriesOf, type OverTime, overTime, type StackedTileProps } from "../plan-time";
import { Tile } from "../tiles";

// A bar tile: columns over time, shaded by value when the widget asks; by category, ranked
// bars, read against a tick, a goal or a level, with their names inside when it asks.

/** A bar tile's plan, drawn over time as `columns`; the level it names is read out of the answer first. */
const planWith = (columns: OverTime) =>
	leveled(
		"bar",
		(props, drawn, from) =>
			overTime(props, drawn, columns, from) ?? byCategory(props, drawn, "bar", from),
	);

/** What a bar tile draws of its answer. */
export const barPlan = planWith(COLUMNS);
const wholePlan = planWith(everySeriesOf(COLUMNS));

/** Values over time as columns; by category, ranked bars, each with a tick where the widget names what it is read against. */
export const BarTile = ({ everySeries, ...props }: StackedTileProps) => (
	<Tile props={props} plan={everySeries === true ? wholePlan : barPlan} />
);
