import type {
	BarRow,
	Bucket,
	Series as ChartSeries,
	Grain,
	Measure,
	TimeTable,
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

/** A point's time bucket as the charts read it, or undefined when it is missing or unreadable. */
function bucketOf(bucket: TimeBucket | undefined, label: string): Bucket | undefined {
	if (bucket === undefined) return undefined;
	const from = instant(bucket.from);
	const to = instant(bucket.to);
	if (!Number.isFinite(from) || !Number.isFinite(to)) return undefined;
	return { label, from, to, ...(bucket.partial === undefined ? {} : { partial: bucket.partial }) };
}

/** What a series reads beyond its answer: the format, the time's grain, and a widget's own colours. */
export type From = {
	format: CellFormat;
	/** A colour for a series, by its label (a widget's `display.colors`). */
	colors?: Readonly<Record<string, string>> | undefined;
};

/** A drawn series with its values: its slot, its own colour, and whether it is Other. */
function seriesOf(drawn: Drawn, s: Series, from: From): ChartSeries {
	const color = from.colors?.[s.label];
	return {
		key: s.key,
		label: s.label,
		measure: measureOf(s.column, from.format),
		values: drawn.points.map((point) => {
			const value = point[s.key];
			return typeof value === "number" ? value : null;
		}),
		...(s.slot === undefined ? {} : { slot: s.slot }),
		...(color === undefined ? {} : { color }),
		...(s.key === OTHER_KEY ? { other: true } : {}),
	};
}

/**
 * The answer as series over time, when its x axis is time and every point has its bucket;
 * undefined otherwise. `grain` is the time column's own.
 */
export function timeTableOf(
	drawn: Drawn,
	at: From & { grain: Grain | undefined },
): TimeTable | undefined {
	if (drawn.buckets === undefined || at.grain === undefined) return undefined;
	const buckets = drawn.points.map((point, i) => bucketOf(drawn.buckets?.[i], point.x));
	const whole = buckets.filter((b): b is Bucket => b !== undefined);
	if (whole.length !== buckets.length || whole.length === 0) return undefined;
	return {
		x: { kind: "time", grain: at.grain, buckets: whole },
		series: drawn.series.map((s) => seriesOf(drawn, s, at)),
	};
}

/** A bar's row with the place of the point behind it, so a selected bar finds its row. */
export type PlacedRow = BarRow & { point: number };

/** A row's rank, as ranked bars order them: rows with a value, then those with none, then Other. */
const rank = (row: BarRow) => (row.other === true ? 2 : row.value === null ? 1 : 0);

/** Whether a point stands for the values a limit folded together: its row's key is Other. */
function isOther(answer: Pick<TileAnswer, "rows">, drawn: Drawn, point: number): boolean {
	const row = drawn.rowAt(point, "*");
	const cells = row === undefined ? [] : (answer.rows[row] ?? []);
	return cells.some((cell) => isMark(cell) && cell.mark === "other");
}

/**
 * One series as ranked bars, in the order the bars are drawn (largest first, Other last), each
 * row with its point. Drawn with `sort: "given"`, bar `i` is the row at `i`.
 */
export function barRowsOf(
	answer: Pick<TileAnswer, "rows">,
	drawn: Drawn,
	series: Series,
): PlacedRow[] {
	return drawn.points
		.map((point, i): PlacedRow => {
			const value = point[series.key];
			return {
				label: point.x,
				value: typeof value === "number" ? value : null,
				point: i,
				...(isOther(answer, drawn, i) ? { other: true } : {}),
			};
		})
		.toSorted((a, b) => rank(a) - rank(b) || (b.value ?? 0) - (a.value ?? 0) || a.point - b.point);
}

/** The grain of an answer's time column, when its x axis is one. */
export const grainOf = (columns: readonly ResultColumn[]): Grain | undefined =>
	columns.find((c) => roleOf(c) === "time")?.grain;
