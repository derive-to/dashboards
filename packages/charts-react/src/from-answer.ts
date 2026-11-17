import type {
	BarRow,
	Bucket,
	Series as ChartSeries,
	Grain,
	Measure,
	TimeTable,
	Value,
} from "@derive-to/dashboards-charts";
import {
	isMark,
	type ResultColumn,
	roleOf,
	type TileAnswer,
	type TimeBucket,
} from "@derive-to/dashboards-core";
import {
	type CellFormat,
	type Drawn,
	formatCell,
	formatTick,
	OTHER_KEY,
	type Point,
	type Series,
} from "@derive-to/dashboards-react";

// From an answer as the dashboards draw it (`toSeries`) to the charts package's data. The answer's
// columns already say how their values read, so a measure is made from its column, not guessed:
// its text is the dashboards' own cell text, its axis ticks their short form.

/** How a series' values read: by its column's type, unit and format, in the reader's locale. */
export function measureOf(column: ResultColumn, format: CellFormat): Measure {
	return {
		label: column.label,
		tick: (value) => formatTick(value, column, format.locale),
		text: (value) => formatCell(value, column, format),
		...(column.type === "int" ? { whole: true } : {}),
		// A percent is a rate: it is never stacked or summed.
		...(column.format === "percent" ? { additive: false } : {}),
	};
}

/** Text time to the microsecond, as milliseconds; NaN when it is not an instant. */
const instant = (text: string) => Date.parse(text.replace(/(\.\d{3})\d+/u, "$1"));

/**
 * A point's time bucket as the charts read it, or undefined when it is missing or unreadable.
 * It keeps the answer's own name for it: a day's name is its local date, which the charts read
 * as it is, where its first instant would read a day early east of UTC.
 */
function bucketOf(bucket: TimeBucket | undefined): Bucket | undefined {
	if (bucket === undefined) return undefined;
	const from = instant(bucket.from);
	const to = instant(bucket.to);
	if (!Number.isFinite(from) || !Number.isFinite(to)) return undefined;
	return {
		label: bucket.label,
		from,
		to,
		...(bucket.partial === undefined ? {} : { partial: bucket.partial }),
	};
}

/** What a series reads beyond its answer: the format, and a widget's own colours. */
export type From = {
	format: CellFormat;
	/** A colour for a series, by its label (a widget's `display.colors`). */
	colors?: Readonly<Record<string, string>> | undefined;
};

/** A drawn series with its values at the given points: its slot, its own colour, whether it is Other. */
function seriesOf(drawn: Drawn, s: Series, at: From & { points: readonly number[] }): ChartSeries {
	const color = at.colors?.[s.label];
	return {
		key: s.key,
		label: s.label,
		measure: measureOf(s.column, at.format),
		values: at.points.map((i) => {
			const value = drawn.points[i]?.[s.key];
			return typeof value === "number" ? value : null;
		}),
		...(s.slot === undefined ? {} : { slot: s.slot }),
		...(color === undefined ? {} : { color }),
		...(s.key === OTHER_KEY ? { other: true } : {}),
	};
}

/** How an answer is read over time: its time column's grain, the zone its hours are named in. */
export type TimeAt = From & {
	grain: Grain | undefined;
	zone?: string | undefined;
	/** The series to draw; all the answer's when left out. */
	series?: readonly Series[] | undefined;
};

/** Series over time, with the place of the point behind each bucket. */
export type Timed = { table: TimeTable; points: readonly number[] };

/**
 * The answer as series over time, when its x axis is time; undefined otherwise. A point with no
 * bucket (a row with no time) has no place on a time axis and is left out; with none left, the
 * answer is not over time.
 */
export function timeTableOf(drawn: Drawn, at: TimeAt): Timed | undefined {
	if (drawn.buckets === undefined || at.grain === undefined) return undefined;
	const placed = drawn.points.flatMap((_point, i) => {
		const bucket = bucketOf(drawn.buckets?.[i]);
		return bucket === undefined ? [] : [{ i, bucket }];
	});
	if (placed.length === 0) return undefined;
	const points = placed.map((p) => p.i);
	return {
		table: {
			x: {
				kind: "time",
				grain: at.grain,
				buckets: placed.map((p) => p.bucket),
				...(at.zone === undefined ? {} : { zone: at.zone }),
			},
			series: (at.series ?? drawn.series).map((s) => seriesOf(drawn, s, { ...at, points })),
		},
		points,
	};
}

/** A bar's row with the place of the point behind it, so a selected bar finds its row. */
export type PlacedRow = BarRow & { point: number };

/** A row's rank, as ranked bars order them: rows with a value, then those with none, then Other. */
const rank = (row: BarRow) => (row.other === true ? 2 : row.value === null ? 1 : 0);

const byRank = (a: PlacedRow, b: PlacedRow) =>
	rank(a) - rank(b) || (b.value ?? 0) - (a.value ?? 0) || a.point - b.point;

/** Whether a point stands for the values a limit folded together: its x cell is Other. */
function isOther(answer: Pick<TileAnswer, "columns" | "rows">, drawn: Drawn, point: number) {
	const x = answer.columns.findIndex((c) => roleOf(c) !== "measure" && roleOf(c) !== "calc");
	const rows = drawn.series.map((s) => drawn.rowAt(point, s.key));
	const row = rows.find((r) => r !== undefined);
	const cell = row === undefined ? undefined : answer.rows[row]?.[x];
	return cell !== undefined && isMark(cell) && cell.mark === "other";
}

/** The sum of a point's values in the series; none when it has none. */
function sumOf(point: Point, series: readonly Series[]): Value {
	const values = series.flatMap((s) => {
		const value = point[s.key];
		return typeof value === "number" ? [value] : [];
	});
	return values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0);
}

/** Which series make a bar (several are added up), its colours, and the bars' order. */
export type BarsAt = {
	series: readonly Series[];
	colors?: Readonly<Record<string, string>> | undefined;
	/** Largest first, no value after, Other last; or the answer's own order. */
	order?: "rank" | "given";
};

/**
 * Bars by category, in the order they are drawn, each row with its point. A row's value is its
 * series' value, or the sum of several (a split's parts), empty when none has one. Drawn with
 * `sort: "given"`, bar `i` is the row at `i`.
 */
export function barRowsOf(
	answer: Pick<TileAnswer, "columns" | "rows">,
	drawn: Drawn,
	at: BarsAt,
): PlacedRow[] {
	const rows = drawn.points.map((point, i): PlacedRow => {
		const color = at.colors?.[point.x];
		return {
			label: point.x,
			value: sumOf(point, at.series),
			point: i,
			...(isOther(answer, drawn, i) ? { other: true } : {}),
			...(color === undefined ? {} : { color }),
		};
	});
	return at.order === "given" ? rows : rows.toSorted(byRank);
}

/** The grain of an answer's time column, when its x axis is one. */
export const grainOf = (columns: readonly ResultColumn[]): Grain | undefined =>
	columns.find((c) => roleOf(c) === "time")?.grain;
