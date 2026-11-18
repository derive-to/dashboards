import {
	areaChart,
	areaDraws,
	columnChart,
	type Env,
	lineChart,
	multiplesChart,
	pairKey,
	type Scene,
	type TimeTable,
} from "@derive-to/dashboards-charts";
import { displayOf } from "@derive-to/dashboards-core";
import type { Drawn, TileRendererProps } from "@derive-to/dashboards-react";
import { type From, timeTableOf } from "./from-answer";
import { byKey, type Kind, leftOut, noValue, type Plan } from "./plan-parts";

// A chart over time: lines, columns, a stacked area or a small chart per series, each of the
// series read on the first unit's axis: a second unit would be read on the wrong scale.

/** A picture of a table over time, and the kind of chart it is, which the tile's caption names. */
type Picture = { drew: Kind; draw: (data: TimeTable, env: Env) => Scene };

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
function areaPicture(props: TileRendererProps, drawn: Drawn, data: TimeTable): Picture {
	if (!drawn.split && data.series.length > 1)
		return { drew: "line", draw: (table, env) => lineChart(table, {}, env) };
	const share =
		displayOf("area", props.widget.display).share === true &&
		!anyLoss(data) &&
		data.series.some((s) => s.values.some((v) => v !== null && v > 0));
	const form = areaDraws(data);
	return {
		drew: form === "area" ? "area" : form === "lines" ? "line" : "bar",
		draw: (table, env) => areaChart(table, share ? { arrange: "share" } : {}, env),
	};
}

/**
 * How each kind draws a table over time. Columns stack only the parts of a split, as the
 * Recharts tile does: separate measures stand side by side, for a column of Tasks on Hours
 * would reach a total that means nothing.
 */
function pictureOf(props: TileRendererProps, drawn: Drawn, at: { kind: Kind; data: TimeTable }) {
	const { kind, data } = at;
	const own = displayOf("multiples", props.widget.display).ownScales === true;
	const PICTURES: Partial<Record<Kind, Picture>> = {
		bar: {
			drew: "bar",
			draw: (table, env) => columnChart(table, drawn.split ? {} : { arrange: "grouped" }, env),
		},
		area: areaPicture(props, drawn, data),
		multiples: {
			drew: "multiples",
			draw: (table, env) => multiplesChart(table, { shared: !own }, env),
		},
	};
	return (
		PICTURES[kind] ?? { drew: "line" as const, draw: (table, env) => lineChart(table, {}, env) }
	);
}

/**
 * A chart over time, when the answer has a time axis with a bucket for some point. A point with
 * no bucket is named under the chart, never silently dropped.
 */
export function overTime(
	props: TileRendererProps,
	drawn: Drawn,
	kind: Kind,
	from: From,
): Plan | undefined {
	const series = drawn.series.filter((s) => s.axis === "left");
	const timed = timeTableOf(drawn, {
		...from,
		zone: props.answer.receipt.calendar.timezone,
		series,
	});
	if (timed === undefined) return undefined;
	const picture = pictureOf(props, drawn, { kind, data: timed.data });
	const right = drawn.series.filter((s) => !series.includes(s)).map((s) => s.label);
	// A small chart's stop is keyed by its series and its bucket; any other chart's by its bucket.
	const points =
		kind === "multiples"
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
