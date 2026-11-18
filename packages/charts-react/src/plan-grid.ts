import { type GridData, gridChart, type HoverStop, pairKey } from "@derive-to/dashboards-charts";
import { roleOf } from "@derive-to/dashboards-core";
import type { Drawn, Series, TileRendererProps } from "@derive-to/dashboards-react";
import { type From, measureOf, timeTableOf } from "./from-answer";
import { leftOut, type Plan } from "./plan-parts";
import { keyedPoints } from "./point-keys";

// A heat grid: one value by two fields, each cell shaded by its value. Over time the buckets
// run across and the other field's values down; with no time axis the first field's values
// run down and the second's across. A cell is one row of the answer, which a click opens.

/** A grid's data, and for each cell's key the point and the series it is the value of. */
type Grid = { data: GridData; cells: ReadonlyMap<string, { point: number; series: Series }> };

/** The values of each series at each point, as numbers: a cell with none is empty. */
const valueAt = (drawn: Drawn, point: number, series: Series) => {
	const value = drawn.points[point]?.[series.key];
	return typeof value === "number" ? value : null;
};

/** The series a grid draws: the values of one measure. Several measures are not one scale, so the first is drawn. */
function drawnSeries(drawn: Drawn): Series[] {
	const [first] = drawn.series;
	return drawn.series.filter((s) => s.column.id === first?.column.id);
}

/** Buckets across, the split's values down. Undefined when the answer is not over time. */
function overTime(props: TileRendererProps, drawn: Drawn, from: From): Grid | undefined {
	const series = drawnSeries(drawn);
	const zone = props.answer.receipt.calendar.timezone;
	const timed = timeTableOf(drawn, { ...from, zone, series });
	if (timed === undefined) return undefined;
	const { buckets, titles } = timed.data.x;
	const columns = buckets.map((bucket, i) => ({
		label: titles?.[i] ?? bucket.label,
		key: bucket.label,
	}));
	const rows = series.map((s) => ({ label: s.label, key: s.key }));
	const cells = new Map(
		series.flatMap((s) =>
			buckets.map((bucket) => {
				const point = timed.pointOf.get(bucket.label) ?? -1;
				return [pairKey(s.key, bucket.label), { point, series: s }] as const;
			}),
		),
	);
	const values = timed.data.series.map((s) => [...s.values]);
	return { data: { rows, columns, values }, cells };
}

/** The first field's values down, the second's (or the one measure) across. */
function byRows(drawn: Drawn): Grid {
	const series = drawnSeries(drawn);
	const keyed = keyedPoints(drawn);
	const rows = keyed.map(({ point, key }) => ({ label: point.x, key }));
	const columns = series.map((s) => ({ label: s.label, key: s.key }));
	const cells = new Map(
		keyed.flatMap(({ key, i }) =>
			series.map((s) => [pairKey(key, s.key), { point: i, series: s }] as const),
		),
	);
	const values = keyed.map(({ i }) => series.map((s) => valueAt(drawn, i, s)));
	return { data: { rows, columns, values }, cells };
}

/** The word over the row names: the label of the field whose values run down. */
function rowTitleOf(props: TileRendererProps, timed: boolean): string | undefined {
	const keys = props.answer.columns.filter(
		(c) => roleOf(c) === "time" || roleOf(c) === "dimension",
	);
	return keys[timed ? 1 : 0]?.label;
}

/** A heat grid of the answer's first value by its two fields. None for an answer with no value. */
export function gridPlan(props: TileRendererProps, drawn: Drawn, from: From): Plan | undefined {
	const [first] = drawn.series;
	if (first === undefined) return undefined;
	const timed = overTime(props, drawn, from);
	const grid = timed ?? byRows(drawn);
	const measure = measureOf(first.column, props);
	const rowTitle = rowTitleOf(props, timed !== undefined);
	const others = drawn.series.filter((s) => s.column.id !== first.column.id).map((s) => s.label);
	const slot = drawn.split || first.slot === undefined ? {} : { slot: first.slot };
	const cellOf = (stop: HoverStop) => grid.cells.get(stop.key);
	return {
		drawn,
		drew: "heatmap",
		draw: (env) =>
			gridChart(
				grid.data,
				{ measure, ...(rowTitle === undefined ? {} : { rowTitle }), ...slot },
				env,
			),
		pointOf: (stop) => cellOf(stop)?.point,
		seriesOf: (_item, stop) => cellOf(stop)?.series,
		notDrawn: leftOut(others, { drawn, props }),
		points: grid.data.rows.length * grid.data.columns.length,
		empty: grid.data.values.every((row) => row.every((value) => value === null)),
	};
}
