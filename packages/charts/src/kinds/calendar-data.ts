import { type Checked, cleanTable, seriesDigits } from "../data/clean";
import { type Reading, readingOf } from "../data/digits";
import { textAt, topAsWritten } from "../data/format";
import { ChartInputError } from "../data/input-error";
import { type Kept, once } from "../data/remember";
import type { Series, TimeTable, TimeX, Value, ValueIn } from "../data/types";
import { type Parts, partsOf } from "../scale/calendar";
import { shadeOf } from "./grid-data";

// A calendar's data before any of it is drawn: the table a line chart takes, read as days. Each
// bucket is one day of one series; the days run from the first given to the last, and a day
// between them that the table has no bucket for is a day with no value, never left out and
// never zero. A day's date and weekday are read as every chart over time reads a bucket's: from
// its name where that is a local date, else from its first instant in the table's own zone.

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/**
 * How long a bucket that is a day may be. A day is 24 hours but where the clocks change in it,
 * and no zone moves its clocks by more than two hours.
 */
const LENGTH = { least: DAY - 2 * HOUR, most: DAY + 2 * HOUR };

/** The week's first day: 0 Sunday, 1 Monday, 6 Saturday. */
export type WeekStart = 0 | 1 | 6;

/** The week's first day as asked for: Monday when left out, and any other day than the three refused. */
export function weekStartOf(given: unknown): WeekStart {
	if (given === undefined) return 1;
	if (given === 0 || given === 1 || given === 6) return given;
	throw new ChartInputError("weekStart", "Expected 0 (Sunday), 1 (Monday) or 6 (Saturday).");
}

/** One day of a calendar. */
export type Day = {
	/** Its place among the days: whole days from 1 January 1970 to its date. */
	at: number;
	/** Its date, and its weekday (0 Sunday), in the table's own zone. */
	parts: Parts;
	/** What the data calls it: its bucket's name, or its date for a day the table has no bucket for. */
	key: string;
	/** The place of the bucket it was given as; none for a day the table has no bucket for. */
	bucket?: number;
	value: Value;
	/** Whether the data covers only part of it: its value is no day's result yet. */
	part: boolean;
};

/** A day that has a value. */
export type Valued = Day & { value: number };

export type CalendarData = {
	x: TimeX;
	/** The one series a calendar draws. */
	series: Series;
	/** The days the table has a bucket for, in order. */
	given: readonly Day[];
};

/** A date's place among the days: whole days from 1 January 1970. */
function placeOf(parts: Pick<Parts, "year" | "month" | "day">): number {
	const date = new Date(0);
	date.setUTCFullYear(parts.year, parts.month - 1, parts.day);
	return Math.round(date.getTime() / DAY);
}

/** A day of the range that the table has no bucket for: its date, and no value. */
function unvalued(at: number): Day {
	const date = new Date(at * DAY);
	const parts = {
		year: date.getUTCFullYear(),
		month: date.getUTCMonth() + 1,
		day: date.getUTCDate(),
		hour: 0,
		weekday: date.getUTCDay(),
	};
	return { at, parts, key: date.toISOString().slice(0, 10), value: null, part: false };
}

/**
 * Refuses a bucket that is not a day, at its path: one too short or too long to be a day, or
 * one on the same day as the bucket before it (or an earlier one), since a day has one square.
 */
function refuseOdd(x: TimeX, days: readonly Day[]): void {
	for (const [i, bucket] of x.buckets.entries()) {
		const length = bucket.to - bucket.from;
		const before = days[i - 1]?.at ?? Number.NEGATIVE_INFINITY;
		const path = `x.buckets[${String(i)}]`;
		if (length < LENGTH.least || length > LENGTH.most)
			throw new ChartInputError(
				path,
				"Expected a bucket of one day, from its start to the next day's.",
			);
		if ((days[i]?.at ?? before) <= before)
			throw new ChartInputError(
				path,
				"Expected a later day than the bucket before it: one bucket a day.",
			);
	}
}

/** A table read as a calendar's days: refused when its buckets are not days, or it is not of one series. */
function read(table: TimeTable): CalendarData {
	const { x } = table;
	if (x.grain !== "day")
		throw new ChartInputError("x.grain", 'Expected "day": a calendar draws a square for each day.');
	const [series, second] = table.series;
	if (series === undefined || second !== undefined)
		throw new ChartInputError(
			second === undefined ? "series" : "series[1]",
			"Expected one series: a day's square has one colour.",
		);
	const parts = partsOf(x);
	const given = x.buckets.flatMap((bucket, i): Day[] => {
		const own = parts[i];
		if (own === undefined) return [];
		return [
			{
				at: placeOf(own),
				parts: own,
				key: bucket.label,
				bucket: i,
				value: series.values[i] ?? null,
				part: bucket.partial !== undefined,
			},
		];
	});
	refuseOdd(x, given);
	return { x, series, given };
}

/** Each table read once while it holds what it held: a calendar drawn again at a new size reads none of it again. */
const READ: Kept<Checked<TimeTable<ValueIn>>, CalendarData> = new WeakMap();

/** The table as a calendar draws it: cleaned as every chart over time cleans one, then read as days. */
export const cleaned = (checked: Checked<TimeTable<ValueIn>>): CalendarData =>
	once(READ, checked, [], () => read(cleanTable(checked)));

/** How many days the range holds, from the first given to the last. */
export function spanOf(data: CalendarData): number {
	const first = data.given[0];
	const last = data.given.at(-1);
	return first === undefined || last === undefined ? 0 : last.at - first.at + 1;
}

/** Every day of the range in date order: those the table has no bucket for among them, each with no value. */
export const everyDay = (data: CalendarData): Day[] =>
	data.given.flatMap((day, i) => {
		const from = (data.given[i - 1]?.at ?? day.at - 1) + 1;
		return [...Array.from({ length: day.at - from }, (_v, n) => unvalued(from + n)), day];
	});

/** The days that have a value. */
export const valuedOf = (data: CalendarData): Valued[] =>
	data.given.flatMap((day) => (day.value === null ? [] : [{ ...day, value: day.value }]));

/** A day's value as it is written: the host's own text for it, else the measure's. */
export const textOf = (data: CalendarData, day: Day): string | undefined =>
	day.bucket === undefined ? undefined : textAt(data.series, day.bucket);

/**
 * The two values a calendar's shade runs between: its days' least and most, and counted from
 * zero for a measure that adds up, so a day of half the most is half as deep. None for a
 * calendar with no value.
 */
export function endsOf(data: CalendarData): readonly [number, number] | undefined {
	let low = Number.POSITIVE_INFINITY;
	let high = Number.NEGATIVE_INFINITY;
	for (const day of data.given) {
		if (day.value === null) continue;
		low = Math.min(low, day.value);
		high = Math.max(high, day.value);
	}
	if (low > high) return undefined;
	return data.series.measure.additive === false
		? [low, high]
		: [Math.min(0, low), Math.max(0, high)];
}

/** How deep a value's square is, from 0 to 1, by the heatmap's own shading between two ends. */
export const shadeFor = (ends: readonly [number, number]) => shadeOf(ends[0], ends[1]);

/**
 * The busiest day: the one with the highest value as the values are written, whatever way its
 * measure says is better, since the question is which days were busy. A day the data covers
 * only part of is never it. None among days that read alike, or of one day alone.
 */
export function busiestOf(data: CalendarData): Valued | undefined {
	const valued = valuedOf(data);
	const top = topAsWritten(
		valued,
		(day) => day.value,
		data.series.measure.text,
		(day) => !day.part,
	);
	if (top === undefined) return undefined;
	// A day is written in the host's own words where it gives them: among days written alike, none is named.
	const words = textOf(data, top);
	const alike = valued.some((day) => day.at !== top.at && !day.part && textOf(data, day) === words);
	return alike ? undefined : top;
}

/** What the days add up to, for a measure that adds up and a calendar with a value; none otherwise. */
export function totalOf(data: CalendarData): Reading | undefined {
	if (data.series.measure.additive === false) return undefined;
	const valued = valuedOf(data);
	return valued.length === 0
		? undefined
		: readingOf(
				valued.map((day) => ({
					value: day.value,
					digits: day.bucket === undefined ? undefined : seriesDigits(data.series, day.bucket),
				})),
			);
}
