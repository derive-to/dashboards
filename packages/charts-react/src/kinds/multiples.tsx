import { multiplesChart } from "@derive-to/dashboards-charts";
import { displayOf } from "@derive-to/dashboards-core";
import type { TileRendererProps } from "@derive-to/dashboards-react";
import { byCategory } from "../plan-bars";
import { planner } from "../plan-of";
import { type OverTime, overTime } from "../plan-time";
import { Tile } from "../tiles";

// A multiples tile: a small chart for each series over time, on one scale unless the widget
// asks for each its own; by category, bars. Its panels say how tall they are, so a tile sized
// by what it holds is as tall as a panel of every series asks.

/** A small chart per series; a stop is keyed by its series and its bucket. */
const PANELS: OverTime = {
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
export const multiplesPlan = planner("multiples", (props, drawn, from) => {
	const plan = overTime(props, drawn, PANELS, from);
	return plan === undefined
		? byCategory(props, drawn, "multiples", from)
		: { ...plan, panels: true as const };
});

/** A small chart for each series over time, on one scale; by category, bars. */
export const MultiplesTile = (props: TileRendererProps) => (
	<Tile props={props} plan={multiplesPlan} />
);
