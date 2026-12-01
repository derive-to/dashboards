import { exactText } from "../data/digits";
import type { Env, Measure } from "../data/types";
import { periodNote, wordsOf } from "../data/words";
import { noValue, periodOf, soFar, summary } from "../describe";
import { bucketTitles } from "../scale/calendar";
import { lazyStop } from "../scene/lazy";
import type { HoverStop } from "../scene/types";
import {
	busiestOf,
	type CalendarData,
	type Day,
	spanOf,
	textOf,
	totalOf,
	valuedOf,
} from "./calendar-data";
import type { Square } from "./calendar-layout";
import { type CalendarAt, colorOf } from "./calendar-marks";

// What a calendar says: the summary for a reader who cannot see it, and what a pointer finds on
// a day. A day is named as every chart over time names a day, by the host's own name for its
// bucket where it gave one.

const DAY = 86_400_000;

/**
 * Each of some days' whole names, in the days' order: the bucket's, as every chart over time
 * writes it, and for a day the table has no bucket for, the calendar's own name for its date,
 * written by the same writer.
 */
function titlesOf(days: readonly Day[], data: CalendarData, locale: string | undefined): string[] {
	const given = bucketTitles(data.x, locale);
	const others = days.filter((day) => day.bucket === undefined);
	const made = bucketTitles(
		{
			grain: "day",
			buckets: others.map((day) => ({
				label: day.key,
				from: day.at * DAY,
				to: (day.at + 1) * DAY,
			})),
		},
		locale,
	);
	let next = 0;
	return days.map(
		(day) => (day.bucket === undefined ? made[next++] : given[day.bucket]) ?? day.key,
	);
}

/**
 * What a pointer finds on a day: its whole name, that its data covers only part of it, and its
 * value; with no value, its name alone, so a keyboard and a table reach it too.
 */
function stopOf(square: Square, title: string, at: CalendarAt & { data: CalendarData }): HoverStop {
	const { day, box } = square;
	const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
	const note =
		day.bucket === undefined
			? undefined
			: periodNote(at.data.x.buckets[day.bucket], wordsOf(at.env));
	const stop = {
		key: day.key,
		...middle,
		title,
		...(note === undefined ? {} : { note }),
		band: box,
		shaded: true as const,
	};
	// The day's value is written when the stop is first read: building the picture writes none.
	return lazyStop(stop, () => {
		const value = textOf(at.data, day);
		const { series } = at.data;
		return value === undefined
			? []
			: [{ key: series.key, label: series.label, value, color: colorOf(day, at), ...middle }];
	});
}

/** A stop for every day drawn, in date order: a week on is seven stops on, in either arrangement. */
export function stopsOf(data: CalendarData, at: CalendarAt): HoverStop[] {
	const { squares } = at.layout;
	const titles = titlesOf(
		squares.map((square) => square.day),
		data,
		at.env.locale,
	);
	return squares.map((square, i) => stopOf(square, titles[i] ?? square.day.key, { ...at, data }));
}

/** The days a calendar runs between: its first and its last, or its one day. */
function endsOf(data: CalendarData): Day[] {
	const first = data.given[0];
	const last = data.given.at(-1);
	if (first === undefined || last === undefined) return [];
	return first.at === last.at ? [first] : [first, last];
}

/** What a calendar's words are written with. */
export type Wording = { measure: Measure; env: Pick<Env, "locale"> };

/**
 * The calendar in words: what it is of and the days it runs over, what they add up to (for a
 * measure that adds up), its busiest day, and how many days have no value. It says nothing of
 * weekdays: a few weeks of days do not carry a claim about Mondays.
 */
export function describeCalendar(data: CalendarData, at: Wording): string {
	const ends = endsOf(data);
	const busiest = busiestOf(data);
	const named = busiest === undefined ? ends : [...ends, busiest];
	const titles = titlesOf(named, data, at.env.locale);
	const total = totalOf(data);
	return summary(
		[`Calendar of ${at.measure.label} by day`, periodOf(titles.slice(0, ends.length))],
		[
			total === undefined
				? undefined
				: `${exactText(total.value, total.digits, at.measure)} in all${soFar(data.x.buckets.at(-1))}`,
			busiest === undefined
				? undefined
				: `Busiest: ${titles.at(-1) ?? busiest.key}, ${textOf(data, busiest) ?? ""}`,
			noValue(spanOf(data) - valuedOf(data).length, "day"),
		],
	);
}
