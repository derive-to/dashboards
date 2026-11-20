import type { Calendar, DateRange } from "../query/types";
import { bucketStart, shiftBucket } from "./bucket";
import { latest, type Micros, parseDate, parseTextTime } from "./instant";
import { startOfDate } from "./zone";

/** A resolved range: `from` included, `to` excluded. */
export type Span = { from: Micros; to: Micros };

/** An explicit range end: a text time with its offset, or a date meaning its first instant. */
function rangeEnd(text: string, calendar: Calendar): Micros | undefined {
	const date = parseDate(text);
	return date === undefined ? parseTextTime(text) : startOfDate(date, calendar.timezone);
}

/**
 * The instants a date range covers for one request.
 *
 * - Explicit: `[from, to)`; a date end means that day's first instant in the calendar's zone.
 * - Relative, `includeCurrent: false`: the last `n` complete units before the current one.
 * - Relative, `includeCurrent: true`: `n` units, the last of them the current, partial one,
 *   ending at `now` floored to the `quantum`, but never before the current unit starts. A
 *   quantum lets equal requests within it share one cached answer.
 *
 * Units start where buckets of that grain start, in the calendar's zone, week start and
 * fiscal year. Undefined when an explicit end is not valid.
 */
export function resolveRange(
	range: DateRange,
	now: Micros,
	calendar: Calendar,
	quantum: Micros = 1n,
): Span | undefined {
	if ("from" in range) {
		const from = rangeEnd(range.from, calendar);
		const to = rangeEnd(range.to, calendar);
		return from === undefined || to === undefined ? undefined : { from, to };
	}
	const current = bucketStart(now, range.unit, calendar);
	const back = range.includeCurrent ? range.last - 1 : range.last;
	return {
		from: shiftBucket(current, range.unit, -back, calendar),
		to: range.includeCurrent
			? latest(now - (((now % quantum) + quantum) % quantum), current)
			: current,
	};
}

export function inSpan(instant: Micros, span: Span): boolean {
	return instant >= span.from && instant < span.to;
}
