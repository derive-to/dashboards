import { textAt } from "../data/format";
import type { Bucket, Env, Series, TimeTable } from "../data/types";
import { type Words, wordsOf } from "../data/words";
import type { Box, HoverItem, HoverStop, Paint } from "../scene/types";
import { paintAt } from "../theme";

// What a pointer finds on a chart over time: one stop per bucket, with every series' value
// there. A scene carries its stops as data, so any renderer (a React layer, a few lines of
// script on a static page) can draw the same crosshair and tooltip.

export type StopPlace = {
	plot: Box;
	center: (index: number) => number;
	/** Where a series' value sits at a bucket, in pixels; the stop's own top when left out. */
	y?: (series: Series, index: number) => number | undefined;
	/** Where a series' own mark stands at a bucket, when its values there stand apart: its middle. */
	markAt?: (series: Series, index: number) => { x: number; y: number } | undefined;
	titles: readonly string[];
	paints: readonly Paint[];
	/** Each bucket's band, for charts that light the bucket and not a line. */
	band?: number;
};

/** What a stop says of a bucket the data covers only part of. */
function noteOf(partial: Bucket["partial"], words: Words): { note?: string } {
	if (partial === undefined) return {};
	return { note: partial === "start" ? words.partial : words.soFar };
}

/**
 * Where a series' value is found at a bucket: where its own mark is, when the kind says where;
 * else at the bucket's middle, at its height along a line or at the stop's top.
 */
const foundAt = (series: Series, index: number, at: StopPlace): { x: number; y: number } =>
	at.markAt?.(series, index) ?? {
		x: at.center(index),
		y: at.y?.(series, index) ?? at.plot.y,
	};

/** One stop per bucket, each with the series that have a value there. */
export function timeStops(table: TimeTable, env: Env, at: StopPlace): HoverStop[] {
	const words = wordsOf(env);
	return table.x.buckets.map((bucket, i): HoverStop => {
		const x = at.center(i);
		const items = table.series.flatMap((series, s): HoverItem[] => {
			const value = textAt(series, i);
			if (value === undefined) return [];
			const before = series.previous?.[i] ?? null;
			return [
				{
					key: series.key,
					label: series.label,
					value,
					color: paintAt(at.paints, s),
					...foundAt(series, i, at),
					...(before === null ? {} : { aside: words.before(series.measure.text(before)) }),
				},
			];
		});
		return {
			key: bucket.label,
			x,
			y: at.plot.y,
			title: at.titles[i] ?? bucket.label,
			items,
			...noteOf(bucket.partial, words),
			...(at.band === undefined
				? {}
				: {
						band: {
							x: x - at.band / 2,
							y: at.plot.y,
							width: at.band,
							height: at.plot.height,
						},
					}),
		};
	});
}
