import { columnChart } from "@derive-to/dashboards-charts";
import type { OverTime } from "./plan-time";

/**
 * Columns over time, as a bar tile and a funnel over time draw them. They stack only the parts
 * of a split, as the Recharts tile does: separate measures stand side by side, for a column of
 * Tasks on Hours would reach a total that means nothing.
 */
export const COLUMNS: OverTime = {
	picture: (_props, drawn) => ({
		drew: "bar",
		draw: (table, env) => columnChart(table, drawn.split ? {} : { arrange: "grouped" }, env),
	}),
};
