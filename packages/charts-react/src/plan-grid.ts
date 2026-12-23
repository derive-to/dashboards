import {
	type GridData,
	gridChart,
	type HoverStop,
	pairKey,
	type TimeX,
	type Value,
} from "@derive-to/dashboards-charts";
import { type ResultCell, type ResultColumn, roleOf } from "@derive-to/dashboards-core";
import {
	type Drawn,
	isValue,
	pointText,
	type Series,
	type TileRendererProps,
} from "@derive-to/dashboards-react";
import { type From, measureOf, timeTableOf } from "./from-answer";
import { leftOut, noValue, type Plan } from "./plan-parts";
import { keyedPoints } from "./point-keys";

// A heatmap: one value by two fields, each cell shaded by its value. Over time the buckets
// run across and the other field's values down; with no time axis the first field's values
// run down and the second's across. A cell is one row of the answer, which a click opens.

/**
 * A grid's data, for each cell's key the point and the series it is the value of, and the rows
 * of the answer with no place in it (a row with no time bucket), by their names.
 */
type Grid = {
	data: GridData<Value>;
	time?: TimeX;
	cells: ReadonlyMap<string, { point: number; series: Series }>;
	unplaced?: readonly string[];
};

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
			buckets.flatMap((bucket) => {
				const point = timed.pointOf.get(bucket.label);
				return point === undefined
					? []
					: [[pairKey(s.key, bucket.label), { point, series: s }] as const];
			}),
		),
	);
	const values = timed.data.series.map((s) => [...s.values]);
	// Each cell is written as the answer writes it, as a line's or a bar's value is.
	const texts = timed.data.series.map((s) => [...(s.texts ?? [])]);
	return {
		data: { rows, columns, values, texts },
		cells,
		time: timed.data.x,
		unplaced: timed.unplaced,
	};
}

/** A cell's own text, before any formatting; nothing for none, a total or Other. */
function rawText(cell: ResultCell | undefined): string | undefined {
	if (cell === undefined || cell === null) return undefined;
	if (typeof cell !== "object") return String(cell);
	return "v" in cell ? cell.v : undefined;
}

const NUMBERS = new Set(["number", "int", "decimal", "float"]);

/**
 * How a field's values are put in order, where they have one of their own: the order the model
 * declares for them (weekdays Monday first), numbers by size, times by when. None for names.
 */
function orderOf(column: ResultColumn | undefined): ((text: string) => number) | undefined {
	if (column === undefined) return undefined;
	const declared = column.values;
	if (declared !== undefined && declared.length > 0) {
		const place = new Map(declared.map((value, i) => [value, i]));
		return (text) => place.get(text) ?? Number.NaN;
	}
	if (column.type === "time" || roleOf(column) === "time") return (text) => Date.parse(text);
	return NUMBERS.has(column.type) ? Number : undefined;
}

/** The answer's fields that say what a row is of, in its columns' order. */
const keysOf = (answer: From["answer"]) =>
	answer.columns.flatMap((column, i) =>
		roleOf(column) === "time" || roleOf(column) === "dimension" ? [{ column, i }] : [],
	);

/**
 * The series across a grid, in their field's own order where it has one. They come in the
 * order their values first appear in the answer, and an answer ordered by both its fields can
 * still meet a value late: discounts of 10 to 20 percent offered only at twelve months came
 * after 25 to 50, so the columns read 25, 30, … 50, 10, 15, 20. A number or a time has an
 * order of its own, and is read in it. Names keep the answer's order; Other and a value with
 * no number stay last.
 */
function inOrder(series: Series[], drawn: Drawn, from: From): Series[] {
	const [, split, ...more] = keysOf(from.answer);
	const order = more.length === 0 ? orderOf(split?.column) : undefined;
	if (split === undefined || order === undefined) return series;
	const placeOf = (s: Series) => {
		const point = drawn.points.findIndex((_p, i) => drawn.rowAt(i, s.key) !== undefined);
		const row = point === -1 ? undefined : drawn.rowAt(point, s.key);
		const text = row === undefined ? undefined : rawText(from.answer.rows[row]?.[split.i]);
		const at = text === undefined ? Number.NaN : order(text);
		return Number.isFinite(at) ? at : Number.POSITIVE_INFINITY;
	};
	const placed = new Map(series.map((s) => [s, placeOf(s)]));
	return series.toSorted((a, b) => (placed.get(a) ?? 0) - (placed.get(b) ?? 0));
}

/**
 * The rows down a grid in their field's declared order, where the model declares one; else as
 * the answer has them. A value the order does not name stays after those it does.
 */
function rowsInOrder<P extends { i: number }>(
	keyed: readonly P[],
	drawn: Drawn,
	from: From,
): readonly P[] {
	const [first] = keysOf(from.answer);
	const declared = first?.column.values;
	if (first === undefined || declared === undefined || declared.length === 0) return keyed;
	const order = orderOf(first.column);
	if (order === undefined) return keyed;
	const placeOf = (p: P) => {
		const at = order(rawText(drawn.xAt(p.i)) ?? "");
		return Number.isFinite(at) ? at : Number.POSITIVE_INFINITY;
	};
	return keyed.toSorted((a, b) => placeOf(a) - placeOf(b));
}

/** The first field's values down, the second's (or the one measure) across. */
function byRows(drawn: Drawn, from: From): Grid {
	const series = inOrder(drawnSeries(drawn), drawn, from);
	const keyed = rowsInOrder(keyedPoints(drawn), drawn, from);
	const rows = keyed.map(({ point, key }) => ({ label: point.x, key }));
	const columns = series.map((s) => ({ label: s.label, key: s.key }));
	const cells = new Map(
		keyed.flatMap(({ key, i }) =>
			series.map((s) => [pairKey(key, s.key), { point: i, series: s }] as const),
		),
	);
	const values = keyed.map(({ i }) => series.map((s) => valueAt(drawn, i, s)));
	const texts = keyed.map(({ i }) =>
		series.map((s) => pointText(from.answer, drawn, { point: i, series: s }, from.format)),
	);
	return { data: filledGrid({ rows, columns, values, texts }, from), cells };
}

/**
 * A grid with a place for every value of a field that keeps them all (`everyValue`), in the
 * order it declares them, so the hours of a day read as a day. A pair with no row of the answer
 * has no value, mark or drill. Any other field has the values the answer has.
 */
function filledGrid(data: GridData<Value>, from: From): GridData<Value> {
	const [down, across] = keysOf(from.answer).map(({ column }) => column);
	const rows = everyItem(data.rows, down);
	const columns = everyItem(data.columns, across);
	if (rows === undefined && columns === undefined) return data;
	const [downAll, acrossAll] = [rows ?? placed(data.rows), columns ?? placed(data.columns)];
	const align = <T>(cells: readonly (readonly T[])[], none: T) =>
		downAll.map((row) => acrossAll.map((column) => cells[row.at]?.[column.at] ?? none));
	return {
		rows: downAll.map(({ item }) => item),
		columns: acrossAll.map(({ item }) => item),
		values: align(data.values, null),
		texts: align(data.texts ?? [], ""),
	};
}

type Items = GridData<Value>["rows"];

const placed = (items: Items) => items.map((item, at) => ({ at, item }));

/** Each value of a field that keeps them all, with its place among the items drawn; none where one drawn is not declared. */
function everyItem(items: Items, column: ResultColumn | undefined) {
	if (column?.everyValue !== true) return;
	const declared = column.values ?? [];
	const places = new Map(items.map((item, at) => [item.label, at]));
	const known = new Set(declared);
	if (items.some((item) => !known.has(item.label))) return;
	return declared.map((label) => {
		const at = places.get(label) ?? -1;
		return { at, item: items[at] ?? { label, key: label } };
	});
}

/**
 * The words over the row names and the column names: the labels of the fields whose values run
 * down and across. Over time the columns are dates, which need no word over them.
 */
function titlesOf(props: TileRendererProps, timed: boolean) {
	const [first, second] = props.answer.columns.filter((c) => !isValue(c)).map((c) => c.label);
	const [rowTitle, columnTitle] = timed ? [second] : [first, second];
	return {
		...(rowTitle === undefined ? {} : { rowTitle }),
		...(columnTitle === undefined ? {} : { columnTitle }),
	};
}

/**
 * Whether the grid's rows are names, in no order of their own: the field down the grid (the
 * split over time, else the first field) is not a number, a time or a field the model orders.
 */
function rowsUnordered(from: From, timed: boolean): boolean {
	const [first, second] = keysOf(from.answer);
	return orderOf((timed ? second : first)?.column) === undefined;
}

/** Whether the grid's rows have a place for every value of their field, those with none too. */
const keepsEveryRow = (from: From) => keysOf(from.answer)[0]?.column.everyValue === true;

/** A heatmap of the answer's first value by its two fields. None for an answer with no value. */
export function gridPlan(props: TileRendererProps, drawn: Drawn, from: From): Plan | undefined {
	const [first] = drawn.series;
	if (first === undefined) return undefined;
	const timed = overTime(props, drawn, from);
	const grid = timed ?? byRows(drawn, from);
	const measure = measureOf(first.column, props);
	const titles = titlesOf(props, timed !== undefined);
	const others = drawn.series.filter((s) => s.column.id !== first.column.id).map((s) => s.label);
	const slot = drawn.split || first.slot === undefined ? {} : { slot: first.slot };
	const cellOf = (stop: HoverStop) => grid.cells.get(stop.key);
	return {
		drawn,
		drew: "heatmap",
		lying: true,
		draw: (env, how) =>
			gridChart(
				grid.data,
				{
					measure,
					diverging: true,
					...(grid.time === undefined ? {} : { time: grid.time }),
					// Rows that are names and do not all fit: the busiest are drawn, not the first.
					...(rowsUnordered(from, timed !== undefined) ? { keepLargest: true } : {}),
					...(timed === undefined && keepsEveryRow(from) ? { keepFilled: true } : {}),
					...titles,
					...slot,
					// A cell a reader opened is the one marked: the best cell's outline gives way to it.
					...(how?.held === true ? { best: false } : {}),
				},
				env,
			),
		pointOf: (stop) => cellOf(stop)?.point,
		seriesOf: (_item, stop) => cellOf(stop)?.series,
		notDrawn: leftOut(others, { drawn, props, more: grid.unplaced ?? [] }),
		points: grid.data.rows.length * grid.data.columns.length,
		empty: grid.data.values.every((row) => row.every((value) => noValue(value))),
	};
}
