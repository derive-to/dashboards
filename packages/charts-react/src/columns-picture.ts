import { columnChart, type TimeTable } from "@derive-to/dashboards-charts";
import { displayOf } from "@derive-to/dashboards-core";
import type { TileRendererProps } from "@derive-to/dashboards-react";
import { type OverTime, withNotes } from "./plan-time";

/** Under a bar tile that asks for shading of more than one series: why it shades none. */
const notShaded = (why: string) => `The columns are not shaded by value: ${why}.`;

/**
 * Whether a bar tile's columns are shaded by their value (`display.shade`), and what it says
 * when it cannot: the chart shades one series alone, for with two their colours say which series
 * a column is. Only a bar tile asks: a funnel over time draws these columns too, and has no shade.
 */
function shadeOf(props: TileRendererProps, table: TimeTable) {
	const asked =
		props.widget.kind === "bar" && displayOf("bar", props.widget.display).shade === true;
	const count = table.series.length;
	if (!asked) return { shade: false, notes: [] };
	if (count === 1) return { shade: true, notes: [] };
	return {
		shade: false,
		notes: [notShaded(`shading takes one series, and the tile draws ${String(count)}`)],
	};
}

/**
 * Columns over time, as a bar tile and a funnel over time draw them. They stack only the parts
 * of a split, as the Recharts tile does: separate measures stand side by side, for a column of
 * Tasks on Hours would reach a total that means nothing. A bar tile's one series is shaded by
 * value when it asks.
 */
export const COLUMNS: OverTime = {
	filled: true,
	picture: (props, drawn, data, marks) => {
		const { shade, notes } = shadeOf(props, data);
		const display =
			props.widget.kind === "bar" ? displayOf("bar", props.widget.display) : undefined;
		const options = {
			...(display?.striped === true ? { partial: "striped" as const } : {}),
			...(display?.valueLabels === true ? { valueLabels: "auto" as const } : {}),
			...(drawn.split ? {} : { arrange: "grouped" as const }),
			...(shade ? { shade: true } : {}),
			...(marks.length === 0 ? {} : { events: marks }),
		};
		return {
			drew: "bar",
			draw: (table, env) => withNotes(columnChart(table, options, env), notes),
		};
	},
};
