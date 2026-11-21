import type { Env, Header, TimeTable } from "../data/types";
import { headerNodes } from "../layout/frame";
import { labelsUnder, X_ROOM } from "../marks/axes";
import { END_REACH } from "../marks/series-line";
import { type TimeScale, timeScale } from "../scale/time";
import { timeTicks } from "../scale/time-ticks";
import type { AxisRule, Place, ValueAxis } from "../scale/value";
import type { Box, SceneNode } from "../scene/types";
import { valuePlot } from "./value-plot";

// What every chart over time shares: the value axis and its grid, the time axis and its
// labels, the header, and the plot's box between them. A kind adds its marks.

export type TimePlot = {
	buckets: TimeTable["x"]["buckets"];
	plot: Box;
	axis: ValueAxis;
	/** A value's height in the plot, in pixels. */
	place: Place;
	time: TimeScale;
	/** The header, the grid and both axes' labels. */
	base: readonly SceneNode[];
};

export type TimePlotRule = {
	header: Header;
	/** Every value the axis must reach. */
	values: readonly number[];
	zero: AxisRule["zero"];
	/** Bars take a band each; a line runs edge to edge. */
	bands: boolean;
	/** Room above the plot (a legend) and to its right (labels at the lines' ends). */
	top?: number;
	right?: number;
	/** Room under the time, for the line that names what was left out. */
	bottom?: number;
	/** The least room left of the plot: the axis's numbers take more when they are wider. */
	gutter?: number;
};

/** The room right of a plot with no names beside it: the dot at a line's end, and a pixel of air. */
export const END_ROOM = Math.ceil(END_REACH) + 1;

/** The frame of a chart over time. */
export function timePlot(table: TimeTable, env: Env, rule: TimePlotRule): TimePlot {
	const measure = table.series[0]?.measure;
	const { plot, axis, place, grid } = valuePlot(env, {
		header: rule.header,
		values: rule.values,
		zero: rule.zero,
		reads: measure,
		margins: { top: rule.top ?? 0, right: rule.right ?? 0, bottom: X_ROOM + (rule.bottom ?? 0) },
		...(rule.gutter === undefined ? {} : { gutter: rule.gutter }),
	});
	const time = timeScale(table.x, { from: plot.x, to: plot.x + plot.width }, rule.bands);
	const ticks = timeTicks(table.x, {
		center: time.center,
		min: 0,
		max: env.width,
		measure: env.measure,
		...(env.locale === undefined ? {} : { locale: env.locale }),
	});
	const base = [...headerNodes(env, rule.header), ...grid, ...labelsUnder(ticks, plot)];
	return { buckets: table.x.buckets, plot, axis, place, time, base };
}

/** Whether a table has any value to draw: with none, a chart over time is its header alone. */
export const anyValueIn = (table: TimeTable) =>
	table.series.some((s) => s.values.some((v) => v !== null));

/** Every value of a table's series, the comparison period's too. */
export function valuesOf(table: TimeTable): number[] {
	return table.series.flatMap((s) =>
		[...s.values, ...(s.previous ?? [])].filter((v): v is number => v !== null),
	);
}
