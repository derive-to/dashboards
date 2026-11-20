import { type Env, pairKey, type Scene, type TimeTable } from "@derive-to/dashboards-charts";
import type { Drawn, TileRendererProps } from "@derive-to/dashboards-react";
import { type From, timeTableOf } from "./from-answer";
import { byKey, type Kind, leftOut, noValue, type Plan } from "./plan-parts";

// A chart over time: lines, columns, a stacked area or a small chart per series, each of the
// series read on the first unit's axis: a second unit would be read on the wrong scale. What
// picture is drawn is the kind's own (`kinds/*.ts`), handed in: this file imports no kind of
// chart, so a tile of one kind bundles that kind alone.

/** A picture of a table over time, and the kind of chart it is, which the tile's caption names. */
export type Picture = { drew: Kind; draw: (data: TimeTable, env: Env) => Scene };

/** How a kind pictures a table over time, from the tile and what it draws. */
export type PictureOf = (props: TileRendererProps, drawn: Drawn, data: TimeTable) => Picture;

/** How a kind over time draws: its picture, and whether a stop is keyed by series and bucket (a small chart's). */
export type OverTime = { picture: PictureOf; panels?: boolean };

/**
 * A chart over time, when the answer has a time axis with a bucket for some point. A point with
 * no bucket is named under the chart, never silently dropped.
 */
export function overTime(
	props: TileRendererProps,
	drawn: Drawn,
	how: OverTime,
	from: From,
): Plan | undefined {
	const series = drawn.series.filter((s) => s.axis === "left");
	const timed = timeTableOf(drawn, {
		...from,
		zone: props.answer.receipt.calendar.timezone,
		series,
	});
	if (timed === undefined) return undefined;
	const picture = how.picture(props, drawn, timed.data);
	const right = drawn.series.filter((s) => !series.includes(s)).map((s) => s.label);
	// A small chart's stop is keyed by its series and its bucket; any other chart's by its bucket.
	const points =
		how.panels === true
			? new Map(
					series.flatMap((s) =>
						[...timed.pointOf].map(([label, point]) => [pairKey(s.key, label), point] as const),
					),
				)
			: timed.pointOf;
	return {
		drawn,
		drew: picture.drew,
		draw: (env) => picture.draw(timed.data, env),
		pointOf: byKey(points),
		seriesOf: (item) => series.find((s) => s.key === item.key),
		notDrawn: leftOut(right, { drawn, props, more: timed.unplaced }),
		points: timed.data.x.buckets.length,
		empty: timed.data.series.every((s) => s.values.every((value) => noValue(value))),
	};
}
