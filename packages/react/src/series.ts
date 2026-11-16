import {
	isMark,
	type Receipt,
	type ResultCell,
	type ResultColumn,
	type ResultRows,
	type TileAnswer,
} from "@derive-to/dashboards-core";
import { formatCell, plotValue } from "./format";
import { type CellFormat, ENGLISH } from "./messages";

/** One point of a chart: its x label, its place (`#`, never an entry id) and a number per series key. */
export type Point = { x: string } & Record<string, number | string | null>;
/**
 * A drawn series: its key in each point, its label and the column it reads. `axis` is the side
 * of the chart its scale is read on: values in another unit than the first get the right axis.
 */
export type Series = { key: string; label: string; column: ResultColumn; axis: "left" | "right" };

const isValue = (c: ResultColumn) => c.id.startsWith("m") || c.id.startsWith("c");

/** The series key a dimension's Other draws as. */
export const OTHER_KEY = "other";

const isAll = (cell: ResultCell) => isMark(cell) && cell.mark === "all";

/** What a value is read against: two columns share an axis only when this is equal. */
const scaleOf = (c: ResultColumn) =>
	JSON.stringify([c.unit ?? null, c.format ?? null, c.fraction ?? null]);

/**
 * Chart data from an answer. Key columns (in any order) are the x axis (the first, a time bucket
 * when there is one) and, after it, what splits the series; value columns are what is drawn.
 * With split keys, the first value (the first calc, when there are calcs) becomes one series per
 * combination of the keys ("Design · High"), Other one more. Without, every value is a series.
 * Values in a second unit are read on a right axis; a third unit, or more values than a split can
 * draw, are not drawn and are named in `notDrawn`, never silently dropped. Points and series are
 * keyed by raw values, so two that read alike stay apart. Totals are not drawn.
 */
export function toSeries(
	answer: Pick<TileAnswer, "columns" | "rows">,
	format: CellFormat = {},
): Drawn {
	const at = new Map<string, number>();
	const drawn = drawSeries(answer, format, (point, key, row) => {
		at.set(`${String(point)}|${key}`, row);
	});
	return {
		...drawn,
		rowAt: (point, key) => {
			const index = typeof point === "number" ? point : drawn.points.indexOf(point);
			return at.get(`${String(index)}|${key}`) ?? at.get(`${String(index)}|*`);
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
	rowAt: (point: number | Point, seriesKey: string) => number | undefined;
};

type Shape = {
	answer: Pick<TileAnswer, "columns" | "rows">;
	/** Indices of the key columns: the x axis first, then the split keys. */
	keys: readonly number[];
	keyText: (cell: ResultCell, column: ResultColumn | undefined) => string;
	seen: (point: number, key: string, row: number) => void;
};
type Rows = readonly { row: ResultRows[number]; index: number }[];

/** The values to draw: calcs when there are any (what the widget was built to see), else measures. */
function valuesOf(columns: readonly ResultColumn[]) {
	const all = columns.filter((c) => isValue(c));
	const calcs = all.filter((c) => c.id.startsWith("c"));
	return calcs.length > 0 ? calcs : all;
}

function drawSeries(
	answer: Pick<TileAnswer, "columns" | "rows">,
	format: CellFormat,
	seen: (point: number, key: string, row: number) => void,
): Omit<Drawn, "rowAt"> {
	const keys = answer.columns.flatMap((c, i) => (isValue(c) ? [] : [i]));
	const values = valuesOf(answer.columns);
	const rows = answer.rows
		.map((row, index) => ({ row, index }))
		.filter(({ row }) => !row.some((cell) => isAll(cell)));
	// A key with no value is a group of its own, named as tables name it ("No assignee").
	const keyText = (cell: ResultCell, column: ResultColumn | undefined) => {
		if (cell !== null && cell !== "") return formatCell(cell, column, format);
		const words = format.messages ?? ENGLISH;
		return column === undefined ? words.empty : words.drillNone(column.label);
	};
	const shape = { answer, keys, keyText, seen };
	return keys.length < 2 ? plainSeries(rows, values, shape) : splitSeries(rows, values, shape);
}

/** The x label of a row, from its first key. */
const xOf = (shape: Shape, row: ResultRows[number]) => {
	const at = shape.keys[0];
	return at === undefined ? "" : shape.keyText(row[at] ?? null, shape.answer.columns[at]);
};

/** One series per value: the first unit on the left axis, a second on the right, a third not drawn. */
function plainSeries(
	rows: Rows,
	values: readonly ResultColumn[],
	shape: Shape,
): Omit<Drawn, "rowAt"> {
	const scales = [...new Set(values.map((c) => scaleOf(c)))];
	const side = (c: ResultColumn) => scales.indexOf(scaleOf(c));
	const drawn = values.filter((c) => side(c) < 2);
	const series = drawn.map((column) => ({
		key: column.id,
		label: column.label,
		column,
		axis: side(column) === 0 ? ("left" as const) : ("right" as const),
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
	return { points, series, split: false, notDrawn: values.filter((c) => side(c) >= 2) };
}

/** One value split into a series per combination of the keys after the first; other values are not drawn. */
function splitSeries(
	rows: Rows,
	values: readonly ResultColumn[],
	shape: Shape,
): Omit<Drawn, "rowAt"> {
	const [first, ...rest] = values;
	if (first === undefined) return { points: [], series: [], split: true, notDrawn: [] };
	const { answer, keys, keyText } = shape;
	const valueAt = answer.columns.indexOf(first);
	const byX = new Map<string, Point>();
	const names = new Map<string, string>();
	for (const { row, index } of rows) {
		const splitCells = keys.slice(1).map((i) => row[i] ?? null);
		const key = splitKey(splitCells);
		const label = splitCells.map((cell, i) => keyText(cell, answer.columns[keys[i + 1] ?? -1]));
		names.set(key, label.join(" · "));
		const xKey = JSON.stringify(row[keys[0] ?? 0] ?? null);
		const point: Point = byX.get(xKey) ?? { x: xOf(shape, row), "#": byX.size };
		point[key] = plotValue(row[valueAt] ?? null);
		byX.set(xKey, point);
		shape.seen(Number(point["#"]), key, index);
	}
	// Other is the last segment, whatever order the rows came in.
	const series = [...names]
		.map(([key, label]) => ({ key, label, column: first, axis: "left" as const }))
		.toSorted((a, b) => Number(a.key === OTHER_KEY) - Number(b.key === OTHER_KEY));
	return { points: [...byX.values()], series, split: true, notDrawn: rest };
}

/** A series' key from its split cells: Other stays "other", any value is its raw JSON. */
function splitKey(cells: readonly ResultCell[]): string {
	const [only] = cells;
	if (cells.length === 1 && only !== undefined && isMark(only)) return only.mark;
	return `s${JSON.stringify(cells.length === 1 ? (only ?? null) : cells)}`;
}

/**
 * The row of the answer behind a point of any chart kit's series, by the point's place (or the
 * point) and the series key; undefined for a point no row stands behind. Pass it to
 * `drill.open(row, series.column.id)` to open what is behind the point.
 */
export const rowAt = (drawn: Drawn, point: number | Point, seriesKey: string): number | undefined =>
	drawn.rowAt(point, seriesKey);

const DAY = 86_400_000;
const DAYS: Partial<Record<string, number>> = { day: 1, week: 7 };
const MONTHS: Partial<Record<string, number>> = { month: 1, quarter: 3, year: 12 };

/** A calendar date ("2026-11-16") as the UTC midnight that names it. */
const dateOf = (text: string) => {
	const [year = 0, month = 1, day = 1] = text.slice(0, 10).split("-").map(Number);
	return Date.UTC(year, month - 1, day);
};

/** Where a bucket that starts on a calendar date ends, at its grain; none for a grain it cannot step. */
function bucketEnd(start: number, grain: string): number | undefined {
	const days = DAYS[grain];
	if (days !== undefined) return start + days * DAY;
	const months = MONTHS[grain];
	if (months === undefined) return undefined;
	const at = new Date(start);
	return Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + months, at.getUTCDate());
}

/** An instant as the calendar day it falls on in a zone, named as a bucket names its day. */
const dayIn = (instant: string, timeZone: string) =>
	new Intl.DateTimeFormat("en-CA", {
		timeZone,
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
	}).format(new Date(instant));

/**
 * Whether the answer's last time bucket is still running: the range ends before the bucket
 * does, as this week does on its Monday. Its value is not final, so a chart marks it rather
 * than draw it as a fall.
 */
export function lastBucketOpen(
	answer: Pick<TileAnswer, "columns" | "rows"> & { receipt: Pick<Receipt, "range" | "calendar"> },
): boolean {
	const grain = answer.columns[0]?.grain;
	const to = answer.receipt.range?.to;
	const last = answer.rows.findLast((row) => typeof row[0] === "string")?.[0];
	if (grain === undefined || to === undefined || typeof last !== "string") return false;
	if (!/^\d{4}-\d{2}-\d{2}/u.test(last)) return false;
	const end = bucketEnd(dateOf(last), grain);
	return end !== undefined && dateOf(dayIn(to, answer.receipt.calendar.timezone)) + DAY < end;
}
