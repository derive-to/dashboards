import type { Calendar, DateRange } from "../query/types";
import { fromLocal, type OffsetAt, shiftedStart, UTC_OFFSET } from "./bucket";
import { type Micros, parseTextTime } from "./instant";

/** A resolved range: `from` included, `to` excluded. */
export type Span = { from: Micros; to: Micros };

/**
 * The instants a date range covers for one request.
 *
 * - Explicit: `[from, to)` as written.
 * - Relative, `includeCurrent: false`: the last `n` complete units before the current one.
 * - Relative, `includeCurrent: true`: `n` units, the last of them the current, partial one,
 *   ending at `now`.
 *
 * Units start where buckets of that grain start, in the calendar's zone, week start and
 * fiscal year. Undefined when an explicit end is not valid text time.
 */
export function resolveRange(
	range: DateRange,
	now: Micros,
	calendar: Calendar,
	offsetAt: OffsetAt = UTC_OFFSET,
): Span | undefined {
	if ("from" in range) {
		const from = parseTextTime(range.from);
		const to = parseTextTime(range.to);
		return from === undefined || to === undefined ? undefined : { from, to };
	}
	const back = range.includeCurrent ? range.last - 1 : range.last;
	const start = shiftedStart(now, range.unit, -back, { calendar, offsetAt });
	const current = shiftedStart(now, range.unit, 0, { calendar, offsetAt });
	return {
		from: fromLocal(start, offsetAt),
		to: range.includeCurrent
			? Math.max(now, fromLocal(current, offsetAt))
			: fromLocal(current, offsetAt),
	};
}

export function inSpan(instant: Micros, span: Span): boolean {
	return instant >= span.from && instant < span.to;
}
