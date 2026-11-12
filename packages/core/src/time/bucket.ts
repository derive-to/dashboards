import type { Calendar, Grain } from "../query/types";
import { formatTextTime, MICROS_PER_HOUR, type Micros } from "./instant";
import { microsOf, Temporal, zonedAt } from "./temporal";
import { startOfDate } from "./zone";

type DateGrain = Exclude<Grain, "hour">;

const UNIT: Record<DateGrain, Temporal.DurationLike> = {
	day: { days: 1 },
	week: { weeks: 1 },
	month: { months: 1 },
	quarter: { months: 3 },
	year: { years: 1 },
};

function times(unit: Temporal.DurationLike, n: number): Temporal.DurationLike {
	return Object.fromEntries(Object.entries(unit).map(([k, v]) => [k, Number(v) * n]));
}

/** The local calendar date a day-or-longer bucket starts on, by week start and fiscal year. */
function startDate(
	date: Temporal.PlainDate,
	grain: DateGrain,
	calendar: Calendar,
): Temporal.PlainDate {
	switch (grain) {
		case "day":
			return date;
		case "week":
			return date.subtract({ days: (date.dayOfWeek - calendar.weekStart + 7) % 7 });
		case "month":
			return date.with({ day: 1 });
		case "quarter":
		case "year": {
			const sinceFiscal = (date.month - calendar.fiscalYearStartMonth + 12) % 12;
			const back = grain === "year" ? sinceFiscal : sinceFiscal % 3;
			return date.with({ day: 1 }).subtract({ months: back });
		}
	}
}

function hourStart(instant: Micros, zone: string): Micros {
	return microsOf(zonedAt(instant, zone).round({ smallestUnit: "hour", roundingMode: "floor" }));
}

/**
 * The first instant of the bucket an instant falls in, in the calendar's zone. A day bucket
 * starts at the day's first instant, so it lasts 23 or 25 hours across a clock change.
 */
export function bucketStart(instant: Micros, grain: Grain, calendar: Calendar): Micros {
	const zone = calendar.timezone;
	if (grain === "hour") return hourStart(instant, zone);
	return startOfDate(startDate(zonedAt(instant, zone).toPlainDate(), grain, calendar), zone);
}

/**
 * The first instant after a bucket start that begins another bucket. An hour is a real hour,
 * so a repeated wall-clock hour is two buckets and a skipped one is none.
 */
export function nextBucketStart(start: Micros, grain: Grain, calendar: Calendar): Micros {
	return shiftBucket(start, grain, 1, calendar);
}

/** The start of the bucket `n` buckets away from the one starting at `start`. */
export function shiftBucket(start: Micros, grain: Grain, n: number, calendar: Calendar): Micros {
	const zone = calendar.timezone;
	if (grain === "hour") {
		const moved = hourStart(start + n * MICROS_PER_HOUR, zone);
		return n > 0 && moved <= start ? start + n * MICROS_PER_HOUR : moved;
	}
	const date = zonedAt(start, zone).toPlainDate().add(times(UNIT[grain], n));
	return startOfDate(startDate(date, grain, calendar), zone);
}

/**
 * The name of the bucket an instant falls in. Day and longer: the local date it starts on,
 * `2026-03-01`. Hour: the UTC instant it starts at, `2026-11-01T05:00:00.000000Z`, so the
 * repeated hour is two names. Labels sort in time order.
 */
export function bucketLabel(instant: Micros, grain: Grain, calendar: Calendar): string {
	const start = bucketStart(instant, grain, calendar);
	if (grain === "hour") return formatTextTime(start);
	return zonedAt(start, calendar.timezone).toPlainDate().toString();
}

/** Every bucket label a span touches, in order, including a partial first bucket. */
export function bucketLabels(
	span: { from: Micros; to: Micros },
	grain: Grain,
	calendar: Calendar,
): string[] {
	const labels: string[] = [];
	for (let at = bucketStart(span.from, grain, calendar); at < span.to; ) {
		labels.push(bucketLabel(Math.max(at, span.from), grain, calendar));
		at = nextBucketStart(at, grain, calendar);
	}
	return labels;
}

/** The label of a day-or-longer bucket from the epoch day it starts on. */
export function epochDayLabel(epochDay: number): string {
	return new Temporal.PlainDate(1970, 1, 1).add({ days: epochDay }).toString();
}
