import type {
	BarRow,
	Bucket,
	Series as ChartSeries,
	Measure,
	TimeTable,
	Value,
} from "@derive-to/dashboards-charts";
import {
	parseTextTime,
	type ResultCell,
	type ResultColumn,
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
	pointText,
	type Series,
} from "@derive-to/dashboards-react";
import { titlesOf } from "./bucket-names";
import { exactSum } from "./exact-sum";
import { keyedPoints } from "./point-keys";

// From an answer as the dashboards draw it (`toSeries`) to the charts package's data. The answer's
// columns already say how their values read, so a measure is made from its column, not guessed:
// its text is the dashboards' own cell text, its axis ticks their short form. Each value goes
// with the answer's own cell text (a summed bar with the exact sum of its parts' cells), so the
// chart writes what every other tile writes; each bucket goes with its name (`titlesOf`). The
// order bars are drawn in is the chart's to decide; each row and bucket carries a key that leads
// back to its point.

/**
 * How a series' values read: by its column's type, unit and format, in the reader's locale. A
 * percent is a share: a change in one is never written as a percent of a percent.
 *
 * Known gap: whether a measure adds up is the model's fact (its merge rule), but an answer's
 * column does not carry it (`ResultColumn` in core). Until it does, it is guessed here: a
 * percent is a rate and is never summed; anything else is taken to add up, so an average or a
 * max split by a second field is summed into one bar.
 */
export function measureOf(column: ResultColumn, format: CellFormat): Measure {
	return {
		label: column.label,
		tick: (value) => formatTick(value, column, format.locale),
		text: (value) => formatCell(value, column, format),
		...(column.type === "int" ? { whole: true } : {}),
		...(column.format === "percent" ? { additive: false, share: true } : {}),
	};
}

/** Text time as milliseconds, by core's one grammar for it; undefined when it is not an instant. */
function millisOf(text: string): number | undefined {
	const micros = parseTextTime(text);
	return micros === undefined ? undefined : micros / 1000;
}

/**
 * A point's time bucket as the charts read it, or undefined when it is missing or unreadable.
 * It keeps the answer's own name for it: a day's name is its local date, which the charts read
 * as it is, where its first instant would read a day early east of UTC.
 */
function bucketOf(bucket: TimeBucket | undefined): Bucket | undefined {
	if (bucket === undefined) return undefined;
	const from = millisOf(bucket.from);
	const to = millisOf(bucket.to);
	if (from === undefined || to === undefined) return undefined;
	return {
		label: bucket.label,
		from,
		to,
		...(bucket.partial === undefined ? {} : { partial: bucket.partial }),
	};
}

/** What the charts' data is read from: the answer, how its cells read, a widget's own colours. */
export type From = {
	answer: Pick<TileAnswer, "columns" | "rows" | "time">;
	format: CellFormat;
	/** A colour per series, by the series' label (a widget's `display.colors`). */
	colors?: Readonly<Record<string, string>> | undefined;
};

/**
 * A drawn series as the charts take it, at the given points: its values, their cells' text,
 * its slot and colour, and whether it is Other.
 */
function chartSeries(
	drawn: Drawn,
	s: Series,
	at: From & { points: readonly number[] },
): ChartSeries {
	const color = at.colors?.[s.label];
	return {
		key: s.key,
		label: s.label,
		measure: measureOf(s.column, at.format),
		values: at.points.map((i) => {
			const value = drawn.points[i]?.[s.key];
			return typeof value === "number" ? value : null;
		}),
		texts: at.points.map((point) => pointText(at.answer, drawn, { point, series: s }, at.format)),
		...(s.slot === undefined ? {} : { slot: s.slot }),
		...(color === undefined ? {} : { color }),
		...(s.key === OTHER_KEY ? { other: true } : {}),
	};
}

/** The charts' data, and the point behind each key a hover stop carries. */
export type Keyed<T> = { data: T; pointOf: ReadonlyMap<string, number> };

/**
 * The series over time, when the answer's x axis is time; undefined otherwise. The buckets run
 * in the order core sends them, which is time order (`answer.time.buckets`), whatever order the
 * rows came in (a query may sort by a measure, or newest first). A bucket's key is its label,
 * its name `titlesOf`'s. A point with no bucket among `time.buckets` (a row with no time) has
 * no place on a time axis: it is not drawn, and is named in `unplaced` by its own name, the dashboards' word for it
 * ("No week"), for the note under the chart. With none left, the answer is not over time.
 */
export function timeTableOf(
	drawn: Drawn,
	at: From & { series: readonly Series[]; zone?: string | undefined },
): (Keyed<TimeTable> & { unplaced: readonly string[] }) | undefined {
	const time = at.answer.time;
	if (drawn.buckets === undefined || time === undefined) return undefined;
	const order = new Map(time.buckets.map((b, i) => [b.label, i]));
	const all = drawn.points.map((point, i) => {
		const given = drawn.buckets?.[i];
		const bucket = bucketOf(given);
		const place = given === undefined ? undefined : order.get(given.label);
		return bucket === undefined || given === undefined || place === undefined
			? { point }
			: { point, placed: { i, bucket, given, name: point.x, place } };
	});
	const placed = all
		.flatMap((p) => (p.placed === undefined ? [] : [p.placed]))
		.toSorted((a, b) => a.place - b.place);
	if (placed.length === 0) return undefined;
	const points = placed.map((p) => p.i);
	const x = {
		grain: time.grain,
		buckets: placed.map((p) => p.bucket),
		titles: titlesOf(placed, { grain: time.grain, locale: at.format.locale, zone: at.zone }),
		...(at.zone === undefined ? {} : { zone: at.zone }),
	};
	return {
		data: { x, series: at.series.map((s) => chartSeries(drawn, s, { ...at, points })) },
		pointOf: new Map(placed.map((p) => [p.bucket.label, p.i])),
		unplaced: all.flatMap((p) => (p.placed === undefined ? [p.point.x] : [])),
	};
}

/** The sum of a point's values in the series; none when it has none. */
function sumOf(point: Point, series: readonly Series[]): Value {
	const values = series.flatMap((s) => {
		const value = point[s.key];
		return typeof value === "number" ? [value] : [];
	});
	return values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0);
}

/**
 * The answer's own cell behind a point of a series; undefined when no row stands behind it.
 * The lookup is the dashboards' own, inside `pointText` (`packages/react/src/series.ts`), which
 * formats the cell it finds; this copies it until that package exports the cell itself.
 */
function cellOf(
	drawn: Drawn,
	point: number,
	at: From & { series: Series },
): ResultCell | undefined {
	const row = drawn.rowAt(point, at.series.key);
	const column = at.answer.columns.indexOf(at.series.column);
	return row === undefined ? undefined : at.answer.rows[row]?.[column];
}

/**
 * A summed bar's value as the answer would write it: the exact sum of its parts' cells, in their
 * column; undefined when a part has no cell or none core reads exactly.
 */
function sumText(drawn: Drawn, point: number, at: From & { series: readonly Series[] }) {
	const parts = at.series.filter((s) => typeof drawn.points[point]?.[s.key] === "number");
	const cells = parts.map((s) => cellOf(drawn, point, { ...at, series: s }));
	const [first] = parts;
	const known = cells.flatMap((cell) => (cell === undefined ? [] : [cell]));
	const sum = known.length === cells.length ? exactSum(known) : undefined;
	return sum === undefined || first === undefined
		? undefined
		: formatCell(sum, first.column, at.format);
}

/**
 * A bar's value as the answer writes it: the cell of its one series, or the exact sum of the
 * cells of several (a split's parts).
 */
function textOf(drawn: Drawn, point: number, at: From & { series: readonly Series[] }) {
	const [only] = at.series;
	const text =
		only !== undefined && at.series.length === 1
			? pointText(at.answer, drawn, { point, series: only }, at.format)
			: sumText(drawn, point, at);
	return text === undefined ? {} : { text };
}

/**
 * Bars by category, a row per point in the answer's order, keyed by its raw x cell (`keyedPoints`);
 * `pointOf` leads from a key back to its point. A row's
 * value is its series' value, or the sum of several (a split's parts), empty when none has one.
 * Bars of one series wear that series' own colour, as the dashboards' other tiles paint it. The
 * colour is the series', not a row's: the row that is Other keeps its grey. A sum of several
 * series has no one colour.
 */
export function barRowsOf(drawn: Drawn, at: From & { series: readonly Series[] }): Keyed<BarRow[]> {
	const [only] = at.series;
	const own = only === undefined || at.series.length !== 1 ? undefined : at.colors?.[only.label];
	const keyed = keyedPoints(drawn, at.answer);
	const data = keyed.map(({ point, i, key }): BarRow => {
		const other = drawn.isOther(i);
		return {
			key,
			label: point.x,
			value: sumOf(point, at.series),
			...textOf(drawn, i, at),
			...(other ? { other: true } : {}),
			...(own === undefined || other ? {} : { color: own }),
		};
	});
	return { data, pointOf: new Map(keyed.map(({ key, i }) => [key, i])) };
}
