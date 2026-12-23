import { areaChart, areaDraws, lineChart, type TimeTable } from "@derive-to/dashboards-charts";
import { displayOf } from "@derive-to/dashboards-core";
import { byCategory } from "../plan-bars";
import { planner } from "../plan-of";
import { everySeriesOf, type OverTime, overTime, type StackedTileProps } from "../plan-time";
import { Tile } from "../tiles";

// An area tile: a stacked area over time where the values add up, lines where they do not; by
// category, bars.

/** Whether some value is below zero: such a table has no shares of a whole to read. */
const anyLoss = (data: TimeTable) =>
	data.series.some((s) => s.values.some((value) => value !== null && value < 0));

/**
 * What an area tile draws. Bands are the parts of one split, or one series alone: separate
 * measures (Tasks and Hours) are lines, for a band of one on the other would reach a height,
 * and a share of both, that means nothing. The chart itself draws lines of values that do not
 * add up, and columns of one period or of a series that changes sign (`areaDraws`), so the
 * tile names the picture that is drawn, not the one asked for. Shares are read only of parts
 * none of which is a loss: a share of a whole with a loss in it is no share.
 */
const AREA: OverTime = {
	filled: true,
	picture: (props, drawn, data, marks) => {
		const events = marks.length === 0 ? {} : { events: marks };
		if (!drawn.split && data.series.length > 1)
			return { drew: "line", draw: (table, env) => lineChart(table, events, env) };
		const share =
			displayOf("area", props.widget.display).share === true &&
			!anyLoss(data) &&
			data.series.some((s) => s.values.some((v) => v !== null && v > 0));
		const form = areaDraws(data);
		return {
			drew: form === "area" ? "area" : form === "lines" ? "line" : "bar",
			draw: (table, env) =>
				areaChart(table, { ...(share ? { arrange: "share" as const } : {}), ...events }, env),
		};
	},
};

/** An area tile's plan, drawn over time as `area`. */
const planWith = (area: OverTime) =>
	planner(
		"area",
		(props, drawn, from) =>
			overTime(props, drawn, area, from) ?? byCategory(props, drawn, "area", from),
	);

/** What an area tile draws of its answer. */
export const areaPlan = planWith(AREA);
const wholePlan = planWith(everySeriesOf(AREA));

/** Values over time as a stacked area where they add up, lines where they do not; by category, bars. */
export const AreaTile = ({ everySeries, ...props }: StackedTileProps) => (
	<Tile props={props} plan={everySeries === true ? wholePlan : areaPlan} />
);
