import {
	barChart,
	columnChart,
	type Env,
	type HoverItem,
	type HoverStop,
	lineChart,
	type Scene,
} from "@derive-to/dashboards-charts";
import { displayOf } from "@derive-to/dashboards-core";
import {
	type Drawn,
	type Series,
	type TileRendererProps,
	toSeries,
} from "@derive-to/dashboards-react";
import { barRowsOf, type From, measureOf, timeTableOf } from "./from-answer";

// What a line or bar tile draws of its answer, and what it leaves to the table. Over time, a
// line tile draws lines and a bar tile columns, both of the series read on the first unit's
// axis: a second unit would be read on the wrong scale. Columns stack only a split's parts
// (whose values the chart still stands side by side when they do not add up); separate measures
// stand side by side. By category, both draw bars of one
// value per category. What is not drawn is named under the chart, never silently dropped. The
// chart decides the order it draws in; a hover stop finds its point by its key, never its place,
// and a stop's item its series by the item's key.

export type Kind = "line" | "bar";

/** What a tile draws: the chart for a size, the way back to its rows, and what it leaves out. */
export type Plan = {
	drawn: Drawn;
	/** The kind of chart drawn, which the table's caption names: a line tile by category draws bars. */
	drew: Kind;
	draw: (env: Env) => Scene;
	/** The point behind a hover stop, by the stop's key: a bucket's label, a bar's row key. */
	pointOf: (stop: HoverStop) => number | undefined;
	/**
	 * The series behind an item of a stop, whose row a click opens: over time the series the
	 * item's key names, for bars the one series drawn. Left out when no item stands for one row
	 * (bars that sum a split).
	 */
	seriesOf?: (item: HoverItem) => Series | undefined;
	/**
	 * What the chart does not draw, named under it: the values left to the table, and the points
	 * with no place on its axis (a row with no time bucket, by the dashboards' word for it).
	 */
	notDrawn: readonly string[];
	/** How many points the chart is given: its buckets, or its bars. */
	points: number;
	/** Whether no value of what the chart draws is there: a tile then says so, and draws no chart. */
	empty: boolean;
};

/** How many of the things left out the note names; the rest it counts. */
const NAMED = 3;

/**
 * The note's labels: the series left out, then the values the answer itself does not draw, then
 * whatever else has no place (`more`). The first few are named and the rest counted, the count
 * always last, so it counts everything it stands for.
 */
function leftOut(
	labels: readonly string[],
	at: { drawn: Drawn; props: TileRendererProps; more?: readonly string[] },
): string[] {
	const all = [...labels, ...at.drawn.notDrawn.map((c) => c.label), ...(at.more ?? [])];
	if (all.length <= NAMED) return all;
	return [...all.slice(0, NAMED), at.props.messages.moreRows(all.length - NAMED)];
}

/** The one series a plan draws, as every item's series, when it draws one. */
const oneOf = (series: readonly Series[]) => {
	const [only] = series;
	return only === undefined || series.length !== 1 ? {} : { seriesOf: () => only };
};

/** The point behind a stop's key, in a map from keys to points. */
const byKey = (points: ReadonlyMap<string, number>) => (stop: HoverStop) => points.get(stop.key);

/**
 * Lines or columns over time, when the answer has a time axis with a bucket for some point. A
 * point with no bucket is named under the chart, never silently dropped.
 */
function overTime(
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
	const right = drawn.series.filter((s) => !series.includes(s)).map((s) => s.label);
	// Columns stack only the parts of a split, as the Recharts tile does: separate measures stand
	// side by side, for a column of Tasks on Hours would reach a total that means nothing.
	const draw =
		kind === "line"
			? (env: Env) => lineChart(timed.data, {}, env)
			: (env: Env) => columnChart(timed.data, drawn.split ? {} : { arrange: "grouped" }, env);
	return {
		drawn,
		drew: kind,
		draw,
		pointOf: byKey(timed.pointOf),
		seriesOf: (item) => series.find((s) => s.key === item.key),
		notDrawn: leftOut(right, { drawn, props, more: timed.unplaced }),
		points: timed.data.x.buckets.length,
		empty: timed.data.series.every((s) => s.values.every((value) => value === null)),
	};
}

/** The bars' part of a split that is summed, or drawn alone; none when it is not split. */
type Split = "summed" | "first" | undefined;

/**
 * What the bars leave to the table: a summed split's parts, or the series not drawn (the rest of
 * a split, or the measures after the first), the first few named and the rest counted.
 */
function barsLeftOut(props: TileRendererProps, drawn: Drawn, split: Split): string[] {
	const labels = drawn.series.map((s) => s.label);
	return leftOut(split === "summed" ? labels : labels.slice(1), { drawn, props });
}

/**
 * The order of bars by category: as given for a line tile, and for a bar tile whose x column is
 * a time (grouped with no grain, it has no time axis and still reads in time order); else by
 * value.
 */
const sortOf = (props: TileRendererProps, kind: Kind) =>
	kind === "line" || props.answer.columns[0]?.type === "time"
		? ("given" as const)
		: ("value" as const);

/**
 * Bars by category. A split of a measure that adds up is drawn whole: each bar the sum of its
 * parts, which has no one cell behind it. One that does not (a rate) cannot be summed, so its
 * first part is drawn, its measure named by its column and then that part ("Done · high"), as
 * the dashboards join a split's names. Of several measures, the first is drawn.
 * A line tile keeps the answer's order, which a line was asked to follow, an empty row in its
 * place; a bar tile ranks the bars, empty rows after those with a value, unless its x column is
 * a time (a time grouped with no grain has no time axis, and still reads in time order, as the
 * Recharts bar tile draws it). Either way the chart puts Other last.
 */
function byCategory(
	props: TileRendererProps,
	drawn: Drawn,
	kind: Kind,
	from: From,
): Plan | undefined {
	const [first] = drawn.series;
	if (first === undefined) return undefined;
	const own = measureOf(first.column, props);
	const split: Split = drawn.split ? (own.additive === false ? "first" : "summed") : undefined;
	const series = split === "summed" ? drawn.series : [first];
	const measure = split === "first" ? { ...own, label: `${own.label} · ${first.label}` } : own;
	const bars = barRowsOf(drawn, { ...from, series });
	const sort = sortOf(props, kind);
	const slot = split === "summed" || first.slot === undefined ? {} : { slot: first.slot };
	return {
		drawn,
		drew: "bar",
		draw: (env) => barChart(bars.data, { measure, sort, ...slot }, env),
		pointOf: byKey(bars.pointOf),
		...oneOf(series),
		notDrawn: barsLeftOut(props, drawn, split),
		points: bars.data.length,
		empty: bars.data.every((row) => row.value === null),
	};
}

/**
 * How a tile is drawn: over time as lines or columns, or by category as bars. A widget's own
 * colours are read once, by series label, as the dashboards' other tiles read them.
 */
export function planOf(props: TileRendererProps, kind: Kind): Plan | undefined {
	const drawn = toSeries(props.answer, props, props.slots);
	const colors = displayOf(kind, props.widget.display).colors;
	const from = { answer: props.answer, format: props, colors };
	return overTime(props, drawn, kind, from) ?? byCategory(props, drawn, kind, from);
}

/**
 * The row an item of a stop opens, with the series it is a value of: that series' row at the
 * stop's point; none for an item no one row stands behind.
 */
export function rowOf(plan: Plan, stop: HoverStop, item: HoverItem) {
	const point = plan.pointOf(stop);
	const series = plan.seriesOf?.(item);
	const row =
		point === undefined || series === undefined ? undefined : plan.drawn.rowAt(point, series.key);
	return row === undefined || series === undefined ? undefined : { row, series };
}
