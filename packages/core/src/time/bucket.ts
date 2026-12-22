import type { Calendar, Grain } from "../query/types";
import {
	formatTextTime,
	latest,
	MICROS_PER_HOUR,
	MICROS_PER_MINUTE,
	type Micros,
	parseDate,
	parseTextTime,
} from "./instant";
import { Temporal, zonedAt } from "./temporal";
import { lastChange, nextChange, startOfDate } from "./zone";

type DateGrain = Exclude<Grain, "minute" | "hour">;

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

/** An instant's local wall time floored to the hour, at the instant's own offset. */
function wallHour(instant: Micros, zone: string): Micros {
	const local = instant + BigInt(zonedAt(instant, zone).offsetNanoseconds / 1000);
	return instant - (((local % MICROS_PER_HOUR) + MICROS_PER_HOUR) % MICROS_PER_HOUR);
}

/**
 * The start of an instant's hour bucket: its wall hour. When that hour reaches back past the
 * last clock change, the instant is in the part of an hour just after the change, and shares
 * the bucket the change itself falls in: the hour before's bucket when its wall hour starts
 * there too (clocks moved a whole hour, even at 00:01), and otherwise a bucket starting at the
 * change (clocks moved 30 minutes), so no two buckets overlap. A repeated hour is two buckets.
 */
export function hourStart(instant: Micros, zone: string): Micros {
	const floored = wallHour(instant, zone);
	const change = lastChange(instant, zone);
	if (change === undefined || floored >= change) return floored;
	return floored === hourStart(change - 1n, zone) ? floored : change;
}

/** The next hour bucket's start: the next wall hour, or a clock change before it that starts a bucket. */
function nextHour(start: Micros, zone: string): Micros {
	const hour = wallHour(start, zone) + MICROS_PER_HOUR;
	const change = nextChange(start, zone);
	if (change === undefined || hour <= change) return hour;
	return hourStart(change, zone) === change ? change : nextHour(change, zone);
}

/**
 * The first instant of the bucket an instant falls in, in the calendar's zone. A day bucket
 * starts at the day's first instant (`startOfDate`), so it lasts 23 or 25 hours across a clock
 * change, and every instant is in exactly one.
 */
export function bucketStart(instant: Micros, grain: Grain, calendar: Calendar): Micros {
	const zone = calendar.timezone;
	// Minutes are fixed elapsed intervals, identified by instant even across a clock change.
	if (grain === "minute")
		return instant - (((instant % MICROS_PER_MINUTE) + MICROS_PER_MINUTE) % MICROS_PER_MINUTE);
	if (grain === "hour") return hourStart(instant, zone);
	const date = zonedAt(instant, zone).toPlainDate();
	const start = startOfDate(startDate(date, grain, calendar), zone);
	if (start <= instant) return start;
	// The moment after a midnight the clocks then fall back across: its day starts at the later
	// midnight, so it is in the bucket of the day before.
	return startOfDate(startDate(date.subtract({ days: 1 }), grain, calendar), zone);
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
	if (grain === "minute")
		return bucketStart(start, grain, calendar) + BigInt(n) * MICROS_PER_MINUTE;
	if (grain === "hour") {
		let at = hourStart(start, zone);
		for (let i = 0; i < Math.abs(n); i++)
			at = n > 0 ? nextHour(at, zone) : hourStart(at - 1n, zone);
		return at;
	}
	const date = zonedAt(start, zone).toPlainDate().add(times(UNIT[grain], n));
	return startOfDate(startDate(date, grain, calendar), zone);
}

/**
 * The name of the bucket an instant falls in. Day and longer: the local date it starts on,
 * `2026-03-01`. Hour or minute: the UTC instant it starts at, `2026-11-01T05:00:00.000000Z`, so the
 * repeated hour is two names. Labels sort in time order.
 */
export function bucketLabel(instant: Micros, grain: Grain, calendar: Calendar): string {
	const start = bucketStart(instant, grain, calendar);
	if (grain === "hour" || grain === "minute") return formatTextTime(start);
	return zonedAt(start, calendar.timezone).toPlainDate().toString();
}

/** The instant a bucket's label starts at: a local date in the zone, or an instant. */
export function labelStart(label: string, grain: Grain, calendar: Calendar): Micros | undefined {
	if (grain === "hour" || grain === "minute") return parseTextTime(label);
	const date = parseDate(label);
	return date === undefined ? undefined : startOfDate(date, calendar.timezone);
}

/** Every bucket label a span touches, in order, including a partial first bucket. */
export function bucketLabels(
	span: { from: Micros; to: Micros },
	grain: Grain,
	calendar: Calendar,
	maximum = Infinity,
): string[] {
	const labels: string[] = [];
	for (
		let at = bucketStart(span.from, grain, calendar);
		at < span.to && labels.length < maximum;
	) {
		labels.push(bucketLabel(latest(at, span.from), grain, calendar));
		at = nextBucketStart(at, grain, calendar);
	}
	return labels;
}

/** The label of a day-or-longer bucket from the epoch day it starts on. */
export function epochDayLabel(epochDay: number): string {
	return new Temporal.PlainDate(1970, 1, 1).add({ days: epochDay }).toString();
}
