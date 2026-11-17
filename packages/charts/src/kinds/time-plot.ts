import type { Env, Header, TimeTable } from "../data/types";
import { headerNodes, plotBox } from "../layout/frame";
import { gutterOf, labelsUnder, TICK_FONT, tickTexts, valueGrid, X_ROOM } from "../marks/axes";
import { bucketTitle, partsOf } from "../scale/calendar";
import { type TimeScale, timeScale } from "../scale/time";
import { timeTicks } from "../scale/time-ticks";
import { type Place, placeOn, tickCount, type ValueAxis, valueAxis } from "../scale/value";
import type { Box, SceneNode } from "../scene/types";

// What every chart over time shares: the value axis and its grid, the time axis and its
// labels, the header, and the plot's box between them. A kind adds its marks.

export type TimePlot = {
	buckets: TimeTable["x"]["buckets"];
	plot: Box;
	axis: ValueAxis;
	/** A value's height in the plot, in pixels. */
	place: Place;
	time: TimeScale;
	/** Each bucket's whole name, for a tooltip. */
	titles: readonly string[];
	/** The header, the grid and both axes' labels. */
	base: readonly SceneNode[];
};

export type TimePlotRule = {
	header: Header;
	/** Every value the axis must reach. */
	values: readonly number[];
	zero: "always" | "near";
	/** Bars take a band each; a line runs edge to edge. */
	bands: boolean;
	/** Room above the plot (a legend) and to its right (labels at the lines' ends). */
	top?: number;
	right?: number;
};

/** The frame of a chart over time. */
export function timePlot(table: TimeTable, env: Env, rule: TimePlotRule): TimePlot {
	const measure = table.series[0]?.measure;
	const margins = { top: rule.top ?? 0, right: rule.right ?? 0, bottom: X_ROOM };
	const tall = plotBox(env, rule.header, { ...margins, left: 0 }).height;
	const axis = valueAxis(rule.values, {
		zero: rule.zero,
		count: tickCount(tall),
		...(measure?.whole === true ? { whole: true } : {}),
	});
	const tick = tickTexts(axis, measure);
	const plot = plotBox(env, rule.header, {
		...margins,
		left: gutterOf(axis, tick, env.measure),
	});
	const place = placeOn(axis, plot.y + plot.height, plot.y);
	const time = timeScale(table.x, { from: plot.x, to: plot.x + plot.width }, rule.bands);
	const ticks = timeTicks(table.x, {
		center: time.center,
		min: 0,
		max: env.width,
		measure: env.measure,
		font: TICK_FONT,
		...(env.locale === undefined ? {} : { locale: env.locale }),
	});
	const parts = partsOf(table.x);
	const titles = table.x.buckets.map((bucket, i) => {
		const own = parts[i];
		return own === undefined
			? bucket.label
			: bucketTitle(bucket, { parts: own, grain: table.x.grain }, env.locale);
	});
	const base = [
		...headerNodes(env, rule.header),
		...valueGrid(axis, { plot, place, tick }),
		...labelsUnder(ticks, plot),
	];
	return { buckets: table.x.buckets, plot, axis, place, time, titles, base };
}

/** Every value of a table's series, the comparison period's too. */
export function valuesOf(table: TimeTable): number[] {
	return table.series.flatMap((s) =>
		[...s.values, ...(s.previous ?? [])].filter((v): v is number => v !== null),
	);
}
