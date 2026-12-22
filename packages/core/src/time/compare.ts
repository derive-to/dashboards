import type { Calendar, Grain, WireQuery } from "../query/types";
import { bucketStart, nextBucketStart } from "./bucket";
import { formatTextTime, MICROS_PER_HOUR, MICROS_PER_MINUTE, type Micros } from "./instant";
import type { Span } from "./range";
import { microsOf, zonedAt } from "./temporal";

const MONTHS: Partial<Record<Grain, number>> = { month: 1, quarter: 3, year: 12 };

/**
 * Moves an instant by `n` units in the calendar's local time, keeping its wall-clock time.
 * Months clamp to the end of a shorter month (March 31 back one month is the end of February).
 */
export function shiftInstant(instant: Micros, unit: Grain, n: number, calendar: Calendar): Micros {
	if (unit === "minute") return instant + BigInt(n) * MICROS_PER_MINUTE;
	if (unit === "hour") return instant + BigInt(n) * MICROS_PER_HOUR;
	const local = zonedAt(instant, calendar.timezone);
	const months = MONTHS[unit];
	if (months !== undefined) return microsOf(local.add({ months: months * n }));
	return microsOf(local.add({ days: n * (unit === "week" ? 7 : 1) }));
}

/** Whether two instants fall on one day in the calendar's zone. */
function sameDay(a: Micros, b: Micros, calendar: Calendar): boolean {
	return zonedAt(a, calendar.timezone)
		.toPlainDate()
		.equals(zonedAt(b, calendar.timezone).toPlainDate());
}

/** How many buckets of a grain a span touches, counting a partial first bucket. */
function bucketsSpanned(span: Span, grain: Grain, calendar: Calendar): number {
	if (grain === "minute") {
		const width = span.to - bucketStart(span.from, grain, calendar);
		return Number((width + MICROS_PER_MINUTE - 1n) / MICROS_PER_MINUTE);
	}
	let count = 0;
	for (let start = bucketStart(span.from, grain, calendar); start < span.to; count++) {
		start = nextBucketStart(start, grain, calendar);
	}
	return count;
}

type Time = NonNullable<WireQuery["time"]>;

/**
 * The span a comparison reads.
 *
 * - previous_year: both ends one calendar year back.
 * - a count of units back: both ends back by that many.
 * - a span whose ends clamp to one month end's day keeps its length from its clamped start.
 * - previous_period, relative range: both ends back by the range's own `last` units.
 * - previous_period, explicit range with a grain: both ends back by the buckets it spans.
 * - previous_period, explicit range with no grain: the same length, ending where it starts.
 */
export function comparisonSpan(time: Time, span: Span, calendar: Calendar): Span {
	const shift = (by: Grain, n: number): Span => {
		const from = shiftInstant(span.from, by, -n, calendar);
		const to = shiftInstant(span.to, by, -n, calendar);
		// Both ends can clamp to the same month end (March 30 to 31, back a month): the span then
		// keeps its own length from where it starts, never reading less than it should.
		const squeezed = sameDay(from, to, calendar) && !sameDay(span.from, span.to, calendar);
		return to > from && !squeezed ? { from, to } : { from, to: from + (span.to - span.from) };
	};
	if (time.compare === "previous_year") return shift("year", 1);
	if (typeof time.compare === "object") return shift(time.compare.unit, time.compare.back);
	if ("last" in time.range) return shift(time.range.unit, time.range.last);
	if (time.grain !== undefined)
		return shift(time.grain, bucketsSpanned(span, time.grain, calendar));
	return { from: span.from - (span.to - span.from), to: span.from };
}

/**
 * The query that reads the comparison span: the same shape over that span, with no limit,
 * no Other and no comparison of its own.
 */
export function comparisonQuery(
	query: WireQuery,
	span: Span,
	calendar: Calendar,
): { query: WireQuery; range: { from: string; to: string } } | undefined {
	const time = query.time;
	if (time?.compare === undefined) return undefined;
	const shifted = comparisonSpan(time, span, calendar);
	const range = { from: formatTextTime(shifted.from), to: formatTextTime(shifted.to) };
	const { compare: _compare, ...rest } = time;
	const { limit: _limit, other: _other, ...base } = query;
	return { query: { ...base, time: { ...rest, range } }, range };
}
