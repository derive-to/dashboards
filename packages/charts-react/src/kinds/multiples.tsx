import { multiplesChart } from "@derive-to/dashboards-charts";
import { displayOf } from "@derive-to/dashboards-core";
import type { TileRendererProps } from "@derive-to/dashboards-react";
import { byCategory } from "../plan-bars";
import { planner } from "../plan-of";
import { type OverTime, overTime } from "../plan-time";
import { Tile } from "../tiles";

// A multiples tile: a small chart for each series over time, on one scale unless the widget
// asks for each its own; by category, bars.

/** A small chart per series; a stop is keyed by its series and its bucket. */
export const PANELS: OverTime = {
	panels: true,
	picture: (props) => {
		const own = displayOf("multiples", props.widget.display).ownScales === true;
		return {
			drew: "multiples",
			draw: (table, env) => multiplesChart(table, { shared: !own }, env),
		};
	},
};

/** What a multiples tile draws of its answer. */
export const multiplesPlan = planner(
	"multiples",
	(props, drawn, from) =>
		overTime(props, drawn, PANELS, from) ?? byCategory(props, drawn, "multiples", from),
);

/** A small chart for each series over time, on one scale; by category, bars. */
export const MultiplesTile = (props: TileRendererProps) => (
	<Tile props={props} plan={multiplesPlan} />
);
