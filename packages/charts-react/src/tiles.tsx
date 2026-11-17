import {
	barChart,
	columnChart,
	ENGLISH,
	type Env,
	lineChart,
	type Scene,
	type Words,
} from "@derive-to/dashboards-charts";
import { displayOf } from "@derive-to/dashboards-core";
import { type Drawn, type TileRendererProps, toSeries } from "@derive-to/dashboards-react";
import { useMemo } from "react";
import { Chart } from "./Chart";
import { barRowsOf, grainOf, measureOf, timeTableOf } from "./from-answer";

// Line and bar tiles for Derive Dashboards, drawn by the charts package. Over time, a line tile
// draws lines and a bar tile columns; when the x axis is a category, both draw ranked bars of
// the first series. A click, or Enter on the stop the keyboard is on, opens the row behind it.

/** What a tile draws: the chart for a size, and the place of the point behind each hover stop. */
type Plan = {
	drawn: Drawn;
	draw: (env: Env) => Scene;
	pointAt: (stop: number) => number | undefined;
};

/** How the tile is drawn: over time as lines or columns, or by category as ranked bars. */
function planOf(props: TileRendererProps, kind: "line" | "bar"): Plan | undefined {
	const drawn = toSeries(props.answer, props, props.slots);
	const from = { format: props, colors: displayOf("line", props.widget.display).colors };
	const table = timeTableOf(drawn, { ...from, grain: grainOf(props.answer.columns) });
	if (table !== undefined)
		return {
			drawn,
			draw: (env) => (kind === "line" ? lineChart(table, {}, env) : columnChart(table, {}, env)),
			pointAt: (stop) => stop,
		};
	const [first] = drawn.series;
	if (first === undefined) return undefined;
	const rows = barRowsOf(props.answer, drawn, first);
	const measure = measureOf(first.column, props);
	const slot = first.slot === undefined ? {} : { slot: first.slot };
	return {
		drawn,
		draw: (env) => barChart(rows, { measure, sort: "given", ...slot }, env),
		pointAt: (stop) => rows[stop]?.point,
	};
}

/**
 * A click opens the row behind a stop when the chart has one series; with several, a stop
 * stands for a row of each, and none is the one meant.
 */
function selectOf(props: TileRendererProps, plan: Plan) {
	const { drill } = props;
	const [only] = plan.drawn.series;
	if (drill === undefined || only === undefined || plan.drawn.series.length !== 1) return {};
	return {
		onSelect: (_stop: unknown, index: number) => {
			const point = plan.pointAt(index);
			const row = point === undefined ? undefined : plan.drawn.rowAt(point, only.key);
			if (row !== undefined) drill.open(row, only.column.id);
		},
	};
}

/** A tile's chart, filling its box. */
function Tile({ props, kind }: { props: TileRendererProps; kind: "line" | "bar" }) {
	const { answer, slots, locale, messages, widget } = props;
	// The plan is made again only when the answer or how it reads changes, so its `draw` is stable.
	// biome-ignore lint/correctness/useExhaustiveDependencies: the fields read are listed, not the props object
	const plan = useMemo(
		() => planOf(props, kind),
		[answer, slots, locale, messages, widget.display, kind],
	);
	const words: Words = useMemo(() => ({ ...ENGLISH, soFar: messages.soFar }), [messages]);
	if (plan === undefined) return null;
	return (
		<div className="dd-chart" data-drillable={props.drill !== undefined}>
			<Chart
				draw={plan.draw}
				words={words}
				{...(locale === undefined ? {} : { locale })}
				{...selectOf(props, plan)}
			/>
		</div>
	);
}

/** Values over time as lines; by category, ranked bars. */
export const LineTile = (props: TileRendererProps) => <Tile props={props} kind="line" />;

/** Values over time as columns; by category, ranked bars. */
export const BarTile = (props: TileRendererProps) => <Tile props={props} kind="bar" />;

/** Register with `<DashboardsProvider renderers={D3_RENDERERS}>`. */
export const D3_RENDERERS = { line: LineTile, bar: BarTile };
