import type { Grain, WireQuery } from "../query/types";
import { type Clock, fromLocal, shiftedStart, toLocal } from "./bucket";
import { addMonths, civilFromDays, daysFromCivil } from "./civil";
import { MICROS_PER_DAY, type Micros } from "./instant";
import type { Span } from "./range";

const MICROS_PER_HOUR = 3_600_000_000;

/**
 * Moves an instant by `n` units in the clock's local calendar, keeping its local time of day.
 * Months clamp to the end of a shorter month (March 31 back one month is the end of February).
 */
export function shiftInstant(instant: Micros, unit: Grain, n: number, clock: Clock): Micros {
	const local = toLocal(instant, clock.offsetAt);
	if (unit === "hour") return instant + n * MICROS_PER_HOUR;
	if (unit === "day" || unit === "week") {
		const days = local.days + n * (unit === "week" ? 7 : 1);
		return fromLocal(days * MICROS_PER_DAY + local.micros, clock.offsetAt);
	}
	const months = n * (unit === "month" ? 1 : unit === "quarter" ? 3 : 12);
	const days = daysFromCivil(addMonths(civilFromDays(local.days), months));
	return fromLocal(days * MICROS_PER_DAY + local.micros, clock.offsetAt);
}

/** How many buckets of a grain a span touches, counting a partial first bucket. */
function bucketsSpanned(span: Span, grain: Grain, clock: Clock): number {
	let count = 0;
	for (
		let start = shiftedStart(span.from, grain, 0, clock);
		fromLocal(start, clock.offsetAt) < span.to;
		count++
	) {
		start = shiftedStart(fromLocal(start, clock.offsetAt), grain, 1, clock);
	}
	return count;
}

type Time = NonNullable<WireQuery["time"]>;

/**
 * The span a comparison reads.
 *
 * - previous_year: both ends one calendar year back.
 * - previous_period, relative range: both ends back by the range's own `last` units.
 * - previous_period, explicit range with a grain: both ends back by the buckets it spans.
 * - previous_period, explicit range with no grain: the same length, ending where it starts.
 */
export function comparisonSpan(time: Time, span: Span, clock: Clock): Span {
	const shift = (by: Grain, n: number): Span => ({
		from: shiftInstant(span.from, by, -n, clock),
		to: shiftInstant(span.to, by, -n, clock),
	});
	if (time.compare === "previous_year") return shift("year", 1);
	if ("last" in time.range) return shift(time.range.unit, time.range.last);
	if (time.grain !== undefined) return shift(time.grain, bucketsSpanned(span, time.grain, clock));
	return { from: span.from - (span.to - span.from), to: span.from };
}
