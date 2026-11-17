import {
	barChart,
	columnChart,
	type Env,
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
import { exactly, named } from "./exact";
import { barRowsOf, grainOf, measureOf, timeTableOf } from "./from-answer";

// What a line or bar tile draws of its answer, and what it leaves to the table. Over time, a
// line tile draws the series read on the first unit's axis (a second unit would be read on the
// wrong scale) and a bar tile its columns. By category, both draw bars of one value per
// category. What is not drawn is named under the chart, never silently dropped.

export type Kind = "line" | "bar";

/** What a tile draws: the chart for a size, the way back to its rows, and what it leaves out. */
export type Plan = {
	drawn: Drawn;
	draw: (env: Env) => Scene;
	/** The place of the point behind each hover stop. */
	pointAt: (stop: number) => number | undefined;
	/** The one series whose row a click opens, when a stop stands for one row. */
	opens?: Series;
	/** The labels of the values the chart does not draw, which the table shows. */
	notDrawn: readonly string[];
};

/** How many of a split's parts the note names; the rest it counts. */
const NAMED = 3;

/** Labels for the note: the first few, then how many more. */
function fewOf(labels: readonly string[], props: TileRendererProps): string[] {
	if (labels.length <= NAMED) return [...labels];
	return [...labels.slice(0, NAMED), props.messages.moreRows(labels.length - NAMED)];
}

/** The note's labels: the series left out, then the values the answer itself does not draw. */
const leftOut = (labels: readonly string[], drawn: Drawn) => [
	...labels,
	...drawn.notDrawn.map((c) => c.label),
];

/** The one series a plan draws, when it draws one. */
const oneOf = (series: readonly Series[]) => {
	const [only] = series;
	return only === undefined || series.length !== 1 ? {} : { opens: only };
};

/** Lines or columns over time, when the answer has a time axis with a bucket for some point. */
function overTime(props: TileRendererProps, drawn: Drawn, kind: Kind): Plan | undefined {
	const series = kind === "line" ? drawn.series.filter((s) => s.axis === "left") : drawn.series;
	const timed = timeTableOf(drawn, {
		format: props,
		colors: displayOf(kind, props.widget.display).colors,
		grain: grainOf(props.answer.columns),
		zone: props.answer.receipt.calendar.timezone,
		series,
	});
	if (timed === undefined) return undefined;
	const { table, points } = timed;
	const pointAt = (stop: number) => points[stop];
	const exact = exactly(props, drawn, {
		pointAt,
		seriesOf: (key) => series.find((s) => s.key === key),
	});
	const chart = kind === "line" ? lineChart : columnChart;
	const right = drawn.series.filter((s) => !series.includes(s)).map((s) => s.label);
	return {
		drawn,
		draw: (env) => exact(chart(table, {}, env)),
		pointAt,
		...oneOf(series),
		notDrawn: leftOut(right, drawn),
	};
}

/** The bars' part of a split that is summed, or drawn alone; none when it is not split. */
type Split = "summed" | "first" | undefined;

/** What the bars leave to the table: a summed split's parts, or the series not drawn. */
function barsLeftOut(props: TileRendererProps, drawn: Drawn, split: Split): string[] {
	const labels = drawn.series.map((s) => s.label);
	if (split === "summed") return leftOut(fewOf(labels, props), drawn);
	const rest = labels.slice(1);
	return leftOut(split === "first" ? fewOf(rest, props) : rest, drawn);
}

/** What the scene says of a bar: the answer's exact cell, and a part drawn alone named as itself. */
function finishOf(props: TileRendererProps, at: { drawn: Drawn; split: Split; first: Series }) {
	if (at.split === "summed") return (scene: Scene) => scene;
	return (scene: Scene, pointAt: Plan["pointAt"]) => {
		const exact = exactly(props, at.drawn, { pointAt, seriesOf: () => at.first })(scene);
		return at.split === "first" ? named(at.first.label)(exact) : exact;
	};
}

/**
 * Bars by category. A split of a measure that adds up is drawn whole: each bar the sum of its
 * parts, which has no one cell behind it. One that does not (a rate) cannot be summed, so its
 * first part is drawn and named as itself. Of several measures, the first is drawn. A line tile
 * keeps the answer's order, which a line was asked to follow; a bar tile ranks the bars.
 */
function byCategory(props: TileRendererProps, drawn: Drawn, kind: Kind): Plan | undefined {
	const [first] = drawn.series;
	if (first === undefined) return undefined;
	const measure = measureOf(first.column, props);
	const split: Split = drawn.split ? (measure.additive === false ? "first" : "summed") : undefined;
	const series = split === "summed" ? drawn.series : [first];
	const rows = barRowsOf(props.answer, drawn, {
		series,
		colors: displayOf("bar", props.widget.display).colors,
		order: kind === "line" ? "given" : "rank",
	});
	const pointAt = (stop: number) => rows[stop]?.point;
	const finish = finishOf(props, { drawn, split, first });
	const slot = split === "summed" || first.slot === undefined ? {} : { slot: first.slot };
	return {
		drawn,
		draw: (env) => finish(barChart(rows, { measure, sort: "given", ...slot }, env), pointAt),
		pointAt,
		...oneOf(series),
		notDrawn: barsLeftOut(props, drawn, split),
	};
}

/** How a tile is drawn: over time as lines or columns, or by category as bars. */
export function planOf(props: TileRendererProps, kind: Kind): Plan | undefined {
	const drawn = toSeries(props.answer, props, props.slots);
	return overTime(props, drawn, kind) ?? byCategory(props, drawn, kind);
}
