import { multiplesChart } from "@derive-to/dashboards-charts";
import { displayOf } from "@derive-to/dashboards-core";
import type { TileRendererProps } from "@derive-to/dashboards-react";
import { byCategory } from "../plan-bars";
import { planner } from "../plan-of";
import { type OverTime, overTime } from "../plan-time";
import { Tile } from "../tiles";

// A multiples tile: a small chart for each series over time, on one scale unless the widget
// asks for each its own, drawn as columns when it asks; by category, bars. Its panels say how tall they are, so a tile sized
// by what it holds is as tall as a panel of every series asks.

/**
 * A small chart per series, each a line or, when the widget asks, columns standing on zero (the
 * chart draws lines of a value that does not add up); a stop is keyed by its series and bucket.
 * Each is headed by its total over the range, which a tile of one period's count beside it would
 * contradict with the last bucket's alone; a value that does not add up is headed by its last.
 */
const PANELS: OverTime = {
	panels: true,
	picture: (props, _drawn, _data, marks) => {
		const display = displayOf("multiples", props.widget.display);
		// Of the marked moments a panel shades only the spans: it has no room for their names.
		const spans = marks.filter((mark) => mark.to !== undefined);
		const options = {
			shared: display.ownScales !== true,
			says: "total" as const,
			...(display.columns === true ? { shape: "columns" as const } : {}),
			...(spans.length === 0 ? {} : { events: spans }),
		};
		return { drew: "multiples", draw: (table, env) => multiplesChart(table, options, env) };
	},
};

/** What a multiples tile draws of its answer. */
export const multiplesPlan = planner("multiples", (props, drawn, from) => {
	const own = displayOf("multiples", props.widget.display).ownScales === true;
	const plan = overTime(props, drawn, { ...PANELS, ownScales: own }, from);
	return plan === undefined
		? byCategory(props, drawn, "multiples", from)
		: { ...plan, panels: true as const };
});

/** A small chart for each series over time, on one scale; by category, bars. */
export const MultiplesTile = (props: TileRendererProps) => (
	<Tile props={props} plan={multiplesPlan} />
);
