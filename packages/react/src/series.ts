import {
	isMark,
	isRunning,
	type ResultCell,
	type ResultColumn,
	type ResultRows,
	roleOf,
	type TileAnswer,
	type TimeBucket,
	wholeAnswer,
} from "@derive-to/dashboards-core";
import { bucketOf } from "./bucket-name";
import { isValue } from "./columns";
import { ENGLISH_CELL, formatCell, plotValue } from "./format";
import { readingKey } from "./level-reading";
import type { CellFormat } from "./messages";
import { type SeriesSlots, seriesSlots } from "./series-slots";

/** One point of a chart: its x label, its place (`#`, never an entry id) and a number per series key. */
export type Point = { x: string } & Record<string, number | string | null>;
/**
 * A drawn series: its key in each point, its label and the column it reads. `axis` is the side
 * of the chart its scale is read on: values in another unit than the first get the right axis.
 * `slot` is its place in the palette, which follows the series and not its position: a value of
 * a field keeps its slot whatever else is drawn (`seriesSlots`). Other has none: it is the grey.
 */
export type Series = {
	key: string;
	label: string;
	column: ResultColumn;
	axis: "left" | "right";
	slot?: number;
};

/** The series key a dimension's Other draws as. */
export const OTHER_KEY = "other";
/** Whether a cell is the given mark: Other, or the total row's All. */
const isMarked = (cell: ResultCell, mark: string) => isMark(cell) && cell.mark === mark;

/**
 * Chart data from an answer. Key columns (in any order) are the x axis (the first, a time bucket
 * when there is one) and, after it, what splits the series; value columns are what is drawn.
 * With split keys, the first value (the first calc, when there are calcs) becomes one series per
 * combination of the keys ("Design · High"), Other one more. Without, every value is a series.
 * Values in a second unit are read on a right axis; a third unit, or more values than a split can
 * draw, are not drawn and are named in `notDrawn`, never silently dropped. Points and series are
 * keyed by raw values, so two that read alike stay apart. Totals are not drawn.
 *
 * `slots` is the dashboard's book of palette places, so a value has one colour on every tile;
 * left out, the chart keeps a book of its own.
 */
export function toSeries(answer: Answer, format: CellFormat = {}, slots?: SeriesSlots): Drawn {
	const bySeries = new Map<string, Map<number, number>>();
	const shape = shapeOf(answer, format, slots ?? seriesSlots(), (point, key, row) => {
		let rows = bySeries.get(key);
		if (rows === undefined) {
			rows = new Map();
			bySeries.set(key, rows);
		}
		rows.set(point, row);
	});
	const { xs, ...drawn } = drawSeries(answer, shape);
	return {
		...drawn,
		...bucketsOf(answer, shape.keys, xs),
		isOther: (point) => isMarked(xs[point] ?? null, "other"),
		xAt: (point) => xs[point] ?? null,
		rowAt: (point, key) => {
			const index = typeof point === "number" ? point : drawn.points.indexOf(point);
			return bySeries.get(key)?.get(index) ?? bySeries.get("*")?.get(index);
		},
	};
}

/**
 * What a chart draws, and the way back from any chart kit's point to the answer's row:
 * `rowAt(point, seriesKey)` gives the row's index in `answer.rows` (for a drill), or undefined
 * for a point no row stands behind. `notDrawn` lists the values the chart leaves to the table.
 */
export type Drawn = {
	points: Point[];
	series: Series[];
	split: boolean;
	notDrawn: ResultColumn[];
	/**
	 * When the x axis is time: each point's bucket as instants, in the points' order, `partial`
	 * on one not whole (the week still running). A chart draws time on these; `x` only names it.
	 */
	buckets?: readonly (TimeBucket | undefined)[];
	/** Whether a point stands for the values a limit folded together: its x is Other. */
	isOther: (point: number) => boolean;
	/** A point's raw x cell, as the answer has it; null for a point with none. What a point is of, however it reads. */
	xAt: (point: number) => ResultCell;
	rowAt: (point: number | Point, seriesKey: string) => number | undefined;
};

type Answer = Pick<TileAnswer, "columns" | "rows" | "time">;
type Shape = {
	answer: Answer;
	/** Indices of the key columns: the x axis first, then the split keys. */
	keys: readonly number[];
	keyText: (cell: ResultCell, column: ResultColumn | undefined) => string;
	seen: (point: number, key: string, row: number) => void;
	slots: SeriesSlots;
};
type Rows = readonly { row: ResultRows[number]; index: number }[];
/** What a shape draws, and each point's raw x cell, in the points' order. */
type Drew = Omit<Drawn, "rowAt" | "buckets" | "isOther" | "xAt"> & { xs: readonly ResultCell[] };

/** Each point's time bucket, when the x axis is the answer's time column. */
function bucketsOf(answer: Answer, keys: readonly number[], xs: readonly ResultCell[]) {
	const x = answer.columns[keys[0] ?? -1];
	if (answer.time === undefined || x === undefined || roleOf(x) !== "time") return {};
	const named = new Map(answer.time.buckets.map((b) => [b.label, b]));
	return { buckets: xs.map((cell) => (typeof cell === "string" ? named.get(cell) : undefined)) };
}

/**
 * The values to draw, in the columns' order: calcs when there are any (what the widget was built
 * to see), else measures. A split draws the first.
 */
export function valueColumns(columns: readonly ResultColumn[]): ResultColumn[] {
	const all = columns.filter((c) => isValue(c));
	const calcs = all.filter((c) => roleOf(c) === "calc");
	return calcs.length > 0 ? calcs : all;
}

/** How an answer is read into a chart: its key columns, how a key reads, and the book of slots. */
function shapeOf(
	answer: Answer,
	format: CellFormat,
	slots: SeriesSlots,
	seen: Shape["seen"],
): Shape {
	const keys = answer.columns.flatMap((c, i) => (isValue(c) ? [] : [i]));
	// A key with no value is a group of its own, named as tables name it ("No assignee").
	const keyText = (cell: ResultCell, column: ResultColumn | undefined) => {
		if (cell !== null && cell !== "") return formatCell(cell, column, format);
		const words = format.messages ?? ENGLISH_CELL;
		return column === undefined ? words.empty : words.drillNone(column.label);
	};
	return { answer, keys, keyText, seen, slots };
}

function drawSeries(answer: Answer, shape: Shape): Drew {
	const values = valueColumns(answer.columns);
	const rows = answer.rows
		.map((row, index) => ({ row, index }))
		.filter(({ row }) => !row.some((cell) => isMarked(cell, "all")));
	return shape.keys.length < 2
		? plainSeries(rows, values, shape)
		: splitSeries(rows, values, shape);
}

/** The x label of a row, from its first key. */
const xOf = (shape: Shape, row: ResultRows[number]) => {
	const at = shape.keys[0];
	return at === undefined ? "" : shape.keyText(row[at] ?? null, shape.answer.columns[at]);
};

/** One series per value: the first unit on the left axis, a second on the right, a third not drawn. */
function plainSeries(rows: Rows, values: readonly ResultColumn[], shape: Shape): Drew {
	const scales = [...new Set(values.map((c) => readingKey(c)))];
	const side = (c: ResultColumn) => scales.indexOf(readingKey(c));
	const drawn = values.filter((c) => side(c) < 2);
	// A value's place is its place among the values drawn: the first measure is the first colour.
	const series = drawn.map((column, slot) => ({
		key: column.id,
		label: column.label,
		column,
		axis: side(column) === 0 ? ("left" as const) : ("right" as const),
		slot,
	}));
	const points = rows.map(({ row, index }, i) => {
		shape.seen(i, "*", index);
		const cells = drawn.map((c): [string, ReturnType<typeof plotValue>] => [
			c.id,
			plotValue(row[shape.answer.columns.indexOf(c)] ?? null),
		]);
		const point: Point = { x: xOf(shape, row), "#": i, ...Object.fromEntries(cells) };
		return point;
	});
	const xs = rows.map(({ row }) => row[shape.keys[0] ?? -1] ?? null);
	return { points, series, split: false, notDrawn: values.filter((c) => side(c) >= 2), xs };
}

/** One value split into a series per combination of the keys after the first; other values are not drawn. */
function splitSeries(rows: Rows, values: readonly ResultColumn[], shape: Shape): Drew {
	const [first, ...rest] = values;
	if (first === undefined) return { points: [], series: [], split: true, notDrawn: [], xs: [] };
	const { answer, keys, keyText } = shape;
	const valueAt = answer.columns.indexOf(first);
	const byX = new Map<string, Point>();
	const xs: ResultCell[] = [];
	const names = new Map<string, { label: string; cells: readonly ResultCell[] }>();
	for (const { row, index } of rows) {
		const cells = keys.slice(1).map((i) => row[i] ?? null);
		const key = splitKey(cells);
		const label = cells.map((cell, i) => keyText(cell, answer.columns[keys[i + 1] ?? -1]));
		names.set(key, { label: label.join(" · "), cells });
		const x = row[keys[0] ?? 0] ?? null;
		const xKey = JSON.stringify(x);
		if (!byX.has(xKey)) xs.push(x);
		const point: Point = byX.get(xKey) ?? { x: xOf(shape, row), "#": byX.size };
		point[key] = plotValue(row[valueAt] ?? null);
		byX.set(xKey, point);
		shape.seen(Number(point["#"]), key, index);
	}
	const by = keys.slice(1).flatMap((i) => answer.columns[i] ?? []);
	// Other is the last segment, whatever order the rows came in.
	const series = [...names]
		.map(([key, { label, cells }]) => ({
			key,
			label,
			column: first,
			axis: "left" as const,
			...splitSlot(shape.slots, by, cells),
		}))
		.toSorted((a, b) => Number(a.key === OTHER_KEY) - Number(b.key === OTHER_KEY));
	return { points: [...byX.values()], series, split: true, notDrawn: rest, xs };
}

/**
 * A series' key from its split cells: Other stays "other", any value is its raw JSON. What the
 * book of palette places knows a value by (`SplitSeries.key`), so a chart of a kit of its own
 * that colours a field's values asks the book for the place a split of that field is given.
 */
export function splitKey(cells: readonly ResultCell[]): string {
	const [only] = cells;
	if (cells.length === 1 && only !== undefined && isMark(only)) return only.mark;
	return `s${JSON.stringify(cells.length === 1 ? (only ?? null) : cells)}`;
}

/**
 * Each drawn series' value over the whole range, by its key: read from the answer's whole
 * (`time.whole`), never added up from its buckets, so it is right for a median and for a count of
 * distinct people too. Empty for an answer with no whole.
 */
export function wholeValues(
	answer: Pick<TileAnswer, "columns" | "whole">,
	{ series, split }: Pick<Drawn, "series" | "split">,
): ReadonlyMap<string, ResultCell> {
	const whole = wholeAnswer(answer);
	if (whole === undefined) return new Map();
	const { columns, rows } = whole;
	const keys = columns.flatMap((column, i) => (isValue(column) ? [] : [i]));
	const byKey = new Map(rows.map((row) => [splitKey(keys.map((i) => row[i] ?? null)), row]));
	return new Map(
		series.flatMap(({ key, column }) => {
			const row = split ? byKey.get(key) : rows[0];
			const cell = row?.[columns.findIndex(({ id }) => id === column.id)];
			return cell === undefined || cell === null ? [] : [[key, cell] as const];
		}),
	);
}

/**
 * A split's palette place in the book, by the fields it splits by and its cells; none for
 * Other, the grey. A chart of a kit of its own asks it of a value of a field it colours
 * (`by: [column]`, `cells: [cell]`), so the value wears the colour that field's split gives it.
 */
export function splitSlot(
	slots: SeriesSlots,
	by: readonly ResultColumn[],
	cells: readonly ResultCell[],
): { slot?: number } {
	const key = splitKey(cells);
	return key === OTHER_KEY ? {} : { slot: slots.of({ by, key, cells }) };
}

/**
 * Whether the answer's last time bucket is still running: the range ends before the bucket
 * does, as this week does on its Monday. Its value is not final, so a chart marks it rather
 * than draw it as a fall. The server says so (`answer.time`), by the engine's own calendar.
 */
export function lastBucketOpen(answer: Pick<TileAnswer, "columns" | "rows" | "time">): boolean {
	const at = answer.columns.findIndex((c) => roleOf(c) === "time");
	const last = answer.rows.findLast((row) => typeof row[at] === "string")?.[at];
	return isRunning(bucketOf(answer, last));
}
