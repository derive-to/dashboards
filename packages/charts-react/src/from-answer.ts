import type {
	BarRow,
	Bucket,
	Series as ChartSeries,
	Measure,
	TimeTable,
	Value,
} from "@derive-to/dashboards-charts";
import {
	addsUp,
	durationUnits,
	parseTextTime,
	type ResultColumn,
	type ResultRows,
	roleOf,
	type TileAnswer,
	type TimeBucket,
} from "@derive-to/dashboards-core";
import {
	type CellFormat,
	type Drawn,
	formatCell,
	formatTick,
	isValue,
	levelReading,
	type Messages,
	OTHER_KEY,
	type Point,
	plotValue,
	pointCell,
	pointText,
	type Series,
	sameReading,
} from "@derive-to/dashboards-react";
import { checkColumn } from "./answer-check";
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
 * Whether a column's values add up is the answer's to say (a measure by the model's merge
 * rule, a calc by its formula), and core's `addsUp` is the one reader of it: the parts of a
 * split are summed or stacked only where it says so, never for an answer that does not say.
 *
 * What is not a column of an answer (none, or one with no id, label or type) is refused with a
 * `ChartInputError` at `column`.
 */
export function measureOf(column: ResultColumn, format: CellFormat): Measure {
	checkColumn(column);
	const units = durationUnits(column);
	return {
		label: column.label,
		tick: (value, beside) =>
			formatTick(value, beside === undefined ? column : { ...column, beside }, format.locale),
		// A duration's axis steps in whole days, hours, minutes or seconds.
		...(units === undefined ? {} : { units }),
		text: (value) => formatCell(value, column, format),
		// A decimal given as text is written with every digit, as the tile writes its cell.
		exact: (digits) => formatCell({ t: "decimal", v: digits }, column, format),
		...(column.type === "int" ? { whole: true } : {}),
		additive: addsUp(column),
		...(column.format === "percent" ? { share: true } : {}),
		// Which way is better is the model's to say, and a chart colours a change, a gap or a
		// side as better or worse only where it does: no chart guesses that up is good.
		...(column.better === undefined ? {} : { better: BETTER[column.better] }),
	};
}

/** Which way is better, as a chart's measure says it. */
const BETTER = { higher: "up", lower: "down" } as const;

/**
 * Text time as milliseconds, by core's one reader of it (which brings no calendar library to
 * the page); undefined when it is not an instant.
 */
function millisOf(text: string): number | undefined {
	const micros = parseTextTime(text);
	// A chart places to the millisecond: a Date holds no finer.
	return micros === undefined ? undefined : Number(micros) / 1000;
}

/**
 * A point's time bucket as the charts read it, or undefined when it is missing or unreadable.
 * It keeps the answer's own name for it: a day's name is its local date, which the charts read
 * as it is, where its first instant would read a day early east of UTC.
 */
export function bucketOf(bucket: TimeBucket | undefined): Bucket | undefined {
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

/**
 * What the charts' data is read from: the answer (with the comparison period's rows when the
 * query compares), how its cells read, a widget's own colours.
 */
export type From = {
	answer: Pick<TileAnswer, "columns" | "rows" | "time" | "compare">;
	format: CellFormat;
	/** A colour per series, by the series' label (a widget's `display.colors`). */
	colors?: Readonly<Record<string, string>> | undefined;
};

/**
 * A series' values in the comparison period, place for place against this period's buckets:
 * the value at a point is the comparison's row of the bucket in the same place of its own
 * buckets (`compare.time.buckets`) as the point's bucket has in this period's. A place the
 * comparison has no row for, or no bucket, has no value. Read of an answer with no split, whose
 * rows are one per bucket; a row with no bucket (a total) is of no place.
 */
function previousOf(answer: From["answer"], s: Series, places: readonly number[]): Value[] {
	const time = answer.columns.findIndex((c) => roleOf(c) === "time");
	const value = answer.columns.findIndex((c) => c.id === s.column.id);
	const rows = answer.compare?.rows ?? [];
	const byBucket = new Map(
		rows.flatMap((row) => {
			const label = row[time];
			return typeof label === "string" ? [[label, plotValue(row[value] ?? null)] as const] : [];
		}),
	);
	const buckets = answer.compare?.time?.buckets ?? [];
	return places.map((place) => {
		const label = buckets[place]?.label;
		return label === undefined ? null : (byBucket.get(label) ?? null);
	});
}

/** Where the drawn points are: each one's index among the answer's points and its bucket's place. */
type At = { points: readonly number[]; places: readonly number[] };

/**
 * A drawn series as the charts take it, at the given points: its values, their cells' text,
 * its slot and colour, whether it is Other, and its values in the comparison period when asked
 * (`previous`, by series key).
 */
function chartSeries(
	drawn: Drawn,
	s: Series,
	at: From & At & { previous?: readonly string[] | undefined },
): ChartSeries {
	const color = at.colors?.[s.label];
	const previous = at.previous?.includes(s.key) === true;
	return {
		key: s.key,
		label: s.label,
		measure: measureOf(s.column, at.format),
		values: at.points.map((i) => {
			const value = drawn.points[i]?.[s.key];
			// An answer's value that is not finite (a quotient by zero) is no value to draw.
			return typeof value === "number" && Number.isFinite(value) ? value : null;
		}),
		texts: at.points.map((point) => pointText(at.answer, drawn, { point, series: s }, at.format)),
		...(s.slot === undefined ? {} : { slot: s.slot }),
		...(color === undefined ? {} : { color }),
		...(s.key === OTHER_KEY ? { other: true } : {}),
		...(previous ? { previous: previousOf(at.answer, s, at.places) } : {}),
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
 * ("No week"), for the note under the chart. With none left, the time axis is empty.
 *
 * The series named in `previous` (by key) carry their values in the comparison period
 * (`Series.previous`), laid place for place against this period's buckets; no other series does,
 * so a query that compares draws no period before unless a chart asks for one.
 */
export function timeTableOf(
	drawn: Drawn,
	at: From & {
		series: readonly Series[];
		zone?: string | undefined;
		previous?: readonly string[] | undefined;
	},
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
	const points = placed.map((p) => p.i);
	const places = placed.map((p) => p.place);
	const x = {
		grain: time.grain,
		buckets: placed.map((p) => p.bucket),
		titles: titlesOf(placed, {
			grain: time.grain,
			locale: at.format.locale,
			zone: at.zone,
			weekOf: at.format.messages?.drillWeekOf,
		}),
		...(at.zone === undefined ? {} : { zone: at.zone, weekOf: at.format.messages?.drillWeekOf }),
	};
	return {
		data: { x, series: at.series.map((s) => chartSeries(drawn, s, { ...at, points, places })) },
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
 * A summed bar's value as the answer would write it: the exact sum of its parts' cells, in their
 * column; undefined when a part has no cell or none core reads exactly.
 */
function sumText(drawn: Drawn, point: number, at: From & { series: readonly Series[] }) {
	const parts = at.series.filter((s) => typeof drawn.points[point]?.[s.key] === "number");
	const cells = parts.map((s) => pointCell(at.answer, drawn, { point, series: s }));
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
export function barRowsOf(
	drawn: Drawn,
	at: From & { series: readonly Series[] },
): Keyed<BarRow<Value>[]> {
	const [only] = at.series;
	const own = only === undefined || at.series.length !== 1 ? undefined : at.colors?.[only.label];
	const keyed = keyedPoints(drawn);
	const data = keyed.map(({ point, i, key }): BarRow<Value> => {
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

/** The least size in points written to a tenth, and the least written at all, as the dashboards write a rate's change. */
const LEAST = { tenth: 0.05, hundredth: 0.005 };

/**
 * How a chart writes a share's difference in points, in the dashboards' words for it
 * (`changePoints`, "4 pts"): to a tenth, a smaller one to a hundredth, and one smaller still as
 * less than a hundredth, as the number tile writes a rate's change. A size is as the column holds
 * its values: a fraction of one is a hundred points. None for a column that is no share.
 */
export function pointsIn(
	column: ResultColumn,
	at: { locale?: string | undefined; messages: Pick<Messages, "changePoints" | "changeUnder"> },
): ((size: number) => string) | undefined {
	if (column.format !== "percent") return undefined;
	const write = (digits: number, points: number) =>
		at.messages.changePoints(
			new Intl.NumberFormat(at.locale, { maximumFractionDigits: digits }).format(points),
		);
	return (size) => {
		const points = Math.abs(size) * (column.fraction === true ? 100 : 1);
		if (points >= LEAST.tenth) return write(1, points);
		if (points >= LEAST.hundredth) return write(2, points);
		return points === 0 ? write(1, 0) : at.messages.changeUnder(write(2, 0.01));
	};
}

/** Rows without the cell at a place; rows that do not reach it as they are. */
const cut = (rows: ResultRows, place: number): ResultRows =>
	place < 0 ? rows : rows.map((row) => row.filter((_cell, i) => i !== place));

/**
 * An answer without one of its value columns, by its id: the column, and its cell in every row,
 * the whole's rows (laid out without the time column) and the comparison period's. The rows keep
 * their places, so a row a chart's mark opens is the answer's own row. What a tile reads as a
 * level is no value to draw: it is taken out before the series are read (`toSeries` draws the
 * calcs alone when there are any, and a level is a calc).
 */
export function withoutColumn<A extends Pick<TileAnswer, "columns" | "rows" | "whole" | "compare">>(
	answer: A,
	id: string,
): A {
	const place = answer.columns.findIndex((c) => c.id === id);
	if (place < 0) return answer;
	const timed = answer.columns.findIndex((c) => roleOf(c) === "time");
	const inWhole = timed >= 0 && timed < place ? place - 1 : place;
	const whole = (rows: ResultRows | undefined) =>
		rows === undefined ? {} : { whole: { rows: cut(rows, inWhole) } };
	const { compare } = answer;
	return {
		...answer,
		columns: answer.columns.filter((_c, i) => i !== place),
		rows: cut(answer.rows, place),
		...whole(answer.whole?.rows),
		...(compare === undefined
			? {}
			: { compare: { ...compare, rows: cut(compare.rows, place), ...whole(compare.whole?.rows) } }),
	};
}

/**
 * The level a value column of an answer gives, by its id: its one value in every row, as a calc
 * of a constant or of the total has it (the total row and Other among them; a row with no value
 * says nothing against it). Or why it gives none: the answer has no such value, it is the only
 * value there is (no bar or line is left to read around it), or its value is not the same in
 * every row. Only a level is taken out of the answer, and so out of what is drawn.
 */
export function levelIn(
	answer: Pick<TileAnswer, "columns" | "rows">,
	id: string,
): { column: ResultColumn; value: number } | { why: string } {
	const place = answer.columns.findIndex((c) => c.id === id && isValue(c));
	const column = answer.columns[place];
	if (column === undefined) return { why: "the answer has no such value" };
	if (!answer.columns.some((c) => c !== column && isValue(c)))
		return { why: "it is the only value" };
	const values = new Set(
		answer.rows.flatMap((row) => {
			const value = plotValue(row[place] ?? null);
			return value === null ? [] : [value];
		}),
	);
	const [value] = values;
	return value === undefined || values.size !== 1
		? { why: "it is not one value in every row" }
		: { column, value };
}

/**
 * Whether two columns are read on one scale: in the same unit and format, as the dashboards
 * put two values on one axis (`sameReading`).
 */
export const oneScale = (a: ResultColumn, b: ResultColumn) => sameReading(a, b);

/**
 * Whether a level is read on the scale of what it is read around: a level with no reading of
 * its own (a calc of a constant) takes theirs, and one that states another is none
 * (`levelReading`).
 */
export const onScaleOf = (level: ResultColumn, axis: ResultColumn) =>
	levelReading(level, axis) !== undefined;
