import {
	areaChart,
	columnChart,
	type Env,
	lineChart,
	multiplesChart,
	pairKey,
	type TimeTable,
} from "@derive-to/dashboards-charts";
import { displayOf } from "@derive-to/dashboards-core";
import type { Drawn, TileRendererProps } from "@derive-to/dashboards-react";
import { type From, timeTableOf } from "./from-answer";
import { byKey, type Kind, leftOut, type Plan } from "./plan-parts";

// A chart over time: lines, columns, a stacked area or a small chart per series, each of the
// series read on the first unit's axis: a second unit would be read on the wrong scale.

/**
 * How each kind draws a table over time. Columns stack only the parts of a split, as the
 * Recharts tile does: separate measures stand side by side, for a column of Tasks on Hours
 * would reach a total that means nothing. An area stacks where its values add up, and the
 * chart itself draws lines where they do not.
 */
function drawOf(props: TileRendererProps, drawn: Drawn, kind: Kind) {
	const { display } = props.widget;
	const DRAWS: Partial<Record<Kind, (data: TimeTable, env: Env) => ReturnType<typeof lineChart>>> =
		{
			line: (data, env) => lineChart(data, {}, env),
			bar: (data, env) => columnChart(data, drawn.split ? {} : { arrange: "grouped" }, env),
			area: (data, env) =>
				areaChart(data, displayOf("area", display).share === true ? { arrange: "share" } : {}, env),
			multiples: (data, env) =>
				multiplesChart(data, { shared: displayOf("multiples", display).ownScales !== true }, env),
		};
	return DRAWS[kind] ?? DRAWS.line;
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
	const draw = drawOf(props, drawn, kind);
	if (timed === undefined || draw === undefined) return undefined;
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
		drew: kind,
		draw: (env) => draw(timed.data, env),
		pointOf: byKey(points),
		seriesOf: (item) => series.find((s) => s.key === item.key),
		notDrawn: leftOut(right, { drawn, props, more: timed.unplaced }),
		points: timed.data.x.buckets.length,
		empty: timed.data.series.every((s) => s.values.every((value) => value === null)),
	};
}
