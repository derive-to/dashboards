import { EngineError } from "../error/refusal";
import type { Calendar, DateRange, RelativeRange } from "../query/types";
import { bucketStart, shiftBucket } from "./bucket";
import { shiftInstant } from "./compare";
import { MICROS_PER_SECOND, type Micros, parseDate } from "./instant";
import { type Moment, momentMicros, zonedAt } from "./temporal";
import { parseRangeEnd } from "./text-time";
import { startOfDate } from "./zone";

/** A resolved range: `from` included, `to` excluded. */
export type Span = { from: Micros; to: Micros };

/** An explicit range end: a text time with its offset, or a date meaning its first instant. */
function rangeEnd(text: string, calendar: Calendar): Micros | undefined {
	const date = parseDate(text);
	return date === undefined ? parseRangeEnd(text) : startOfDate(date, calendar.timezone);
}

/** Where a range that includes the current unit ends: with the minute being read. */
export const runningTo = (now: Micros, calendar: Calendar) =>
	shiftBucket(bucketStart(now, "minute", calendar), "minute", 1, calendar);

/** A rolling range's instants: whole minutes for a minute or an hour, else whole days. */
function rolledSpan(range: RelativeRange, now: Micros, calendar: Calendar): Span {
	const step = range.unit === "minute" || range.unit === "hour" ? "minute" : "day";
	const current = bucketStart(now, step, calendar);
	const end = range.includeCurrent ? shiftBucket(current, step, 1, calendar) : current;
	const back = shiftInstant(end, range.unit, -range.last, calendar);
	// A date can hold two midnights (clocks that fall back at 00:01): it starts at its own first instant.
	const zone = calendar.timezone;
	return {
		from: step === "minute" ? back : startOfDate(zonedAt(back, zone).toPlainDate(), zone),
		to: range.includeCurrent ? runningTo(now, calendar) : current,
	};
}

/**
 * The instants a date range covers for one request.
 *
 * - Explicit: `[from, to)`; a date end means that day's first instant in the calendar's zone.
 * - Relative, `includeCurrent: false`: the last `n` complete units before the current one.
 * - Relative, `includeCurrent: true`: `n` units, the last of them the current, partial one,
 *   ending with the minute of `now`, the request's instant (`requestInstant`), which the cache
 *   keys by too. An instant floored to its minute still reads the rows of that minute.
 *
 * - Relative, `rolling`: `n` units back from the end of today, or of this minute for a unit
 *   shorter than a day, wherever units start. A month back keeps the day, or its month's last.
 *
 * Units start where buckets of that grain start, in the calendar's zone, week start and
 * fiscal year. Undefined when an explicit end is not valid.
 */
export function resolveRange(range: DateRange, now: Micros, calendar: Calendar): Span | undefined {
	if ("from" in range) {
		const from = rangeEnd(range.from, calendar);
		const to = rangeEnd(range.to, calendar);
		return from === undefined || to === undefined ? undefined : { from, to };
	}
	if (range.rolling === true) return rolledSpan(range, now, calendar);
	const current = bucketStart(now, range.unit, calendar);
	const back = range.includeCurrent ? range.last - 1 : range.last;
	return {
		from: shiftBucket(current, range.unit, -back, calendar),
		to: range.includeCurrent ? runningTo(now, calendar) : current,
	};
}

export function inSpan(instant: Micros, span: Span): boolean {
	return instant >= span.from && instant < span.to;
}

const isQuantum = (value: unknown): value is number =>
	typeof value === "number" && Number.isSafeInteger(value) && value > 0;

/** The one owner of now floored to the quantum, which the engine and the answer cache both read. */
export function requestInstant(now: Moment, quantumSeconds?: number): Micros {
	const at = momentMicros(now);
	if (quantumSeconds === undefined) return at;
	// The options schema refuses any other quantum at start (`schema/options.ts`); this only guards a caller.
	if (!isQuantum(quantumSeconds))
		throw new EngineError(
			"QUANTUM_INVALID",
			"`cache.quantum` is a whole number of seconds, 1 or more.",
		);
	const quantum = BigInt(quantumSeconds) * MICROS_PER_SECOND;
	return at - (((at % quantum) + quantum) % quantum);
}
