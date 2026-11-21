import { textAt, topAsWritten } from "../data/format";
import type { Env, Series, TimeTable } from "../data/types";
import { course, missingOf, periodOf, spanOf, summary } from "../describe";
import { bucketTitles } from "../scale/calendar";
import type { HoverStop } from "../scene/types";
import type { Course } from "./course-data";
import { type CourseAt, colorOf } from "./course-marks";
import { type Painted, type TimePlan, timeStops } from "./time-chart";

// What a course says: its summary for a reader who cannot see it (what it is a course of, from
// when to when, its first and last value, its highest and lowest), and what a pointer finds at
// each bucket, as on any chart over time.

/** What a course's words are written with: the room's locale, and what it says of columns that are averages. */
export type Wording = { env: Env; merged: Pick<TimePlan, "also" | "noteAt"> };

/** Where its course went, in words: from its first value to its last, and over what. */
function courseSaid(
	table: TimeTable,
	series: Series,
	titles: readonly string[],
): string | undefined {
	const went = course(series, { titles, table });
	// The period its values run over: from the first bucket with one to the last.
	const valued = spanOf(series, titles);
	const over = periodOf(valued);
	return went === undefined || over === undefined || valued.length < 2 ? went : `${went}, ${over}`;
}

/**
 * Its highest and lowest buckets, by name and value, each only when it reads apart from every
 * other value as written: among values that read alike none is named.
 */
function extremes(series: Series, titles: readonly string[]): string[] {
	const valued = series.values.flatMap((v, i) => (v === null ? [] : [{ i, v }]));
	const reads = series.measure.text;
	const high = topAsWritten(valued, (one) => one.v, reads);
	const low = topAsWritten(
		valued,
		(one) => -one.v,
		(value) => reads(-value),
	);
	const said = (word: string, one: { i: number } | undefined) =>
		one === undefined ? [] : [`${word}: ${titles[one.i] ?? ""}, ${textAt(series, one.i) ?? ""}`];
	return [...said("Highest", high), ...said("Lowest", low)];
}

/**
 * What the course shows, in words. With no table at all it says it has nothing to draw; with
 * one it says what it is a course of, where it went and over what, its highest and lowest, that
 * its columns are averages when they are, and what had no value. A course too small to draw
 * says the same: its words do not turn on its room.
 */
export function describeCourse(drawn: Course | undefined, { env, merged }: Wording): string {
	if (drawn === undefined) return summary(["Course"], ["No data"]);
	const { table, series } = drawn;
	const titles = bucketTitles(table.x, env.locale);
	return summary(
		[`Course of ${series.measure.label}`],
		[
			courseSaid(table, series, titles),
			...extremes(series, titles),
			...(merged.also ?? []),
			...missingOf(table),
		],
	);
}

/** What a pointer finds along the course: one stop a bucket, with its value where it has one. */
export function stopsOf(
	drawn: Course,
	at: CourseAt,
	painted: Painted,
	wording: Wording,
): HoverStop[] {
	const { frame } = at.layout;
	return timeStops(drawn.table, at.env, {
		plot: frame.plot,
		center: frame.time.center,
		titles: bucketTitles(drawn.table.x, at.env.locale),
		paints: [colorOf(drawn.series, at)],
		noteAt: wording.merged.noteAt,
		...(painted.dotY === undefined ? {} : { y: painted.dotY }),
		...(painted.markAt === undefined ? {} : { markAt: painted.markAt }),
		...(painted.spanAt === undefined ? {} : { spanAt: painted.spanAt }),
		...(painted.band === undefined ? {} : { band: painted.band }),
	});
}
