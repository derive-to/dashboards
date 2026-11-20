import type { Calendar, DateRange } from "../query/types";
import { bucketStart, shiftBucket } from "./bucket";
import { MICROS_PER_SECOND, type Micros, parseDate } from "./instant";
import { type Moment, momentMicros } from "./temporal";
import { parseRangeEnd } from "./text-time";
import { startOfDate } from "./zone";

/** A resolved range: `from` included, `to` excluded. */
export type Span = { from: Micros; to: Micros };

/** An explicit range end: a text time with its offset, or a date meaning its first instant. */
function rangeEnd(text: string, calendar: Calendar): Micros | undefined {
	const date = parseDate(text);
	return date === undefined ? parseRangeEnd(text) : startOfDate(date, calendar.timezone);
}

/**
 * The instants a date range covers for one request.
 *
 * - Explicit: `[from, to)`; a date end means that day's first instant in the calendar's zone.
 * - Relative, `includeCurrent: false`: the last `n` complete units before the current one.
 * - Relative, `includeCurrent: true`: `n` units, the last of them the current, partial one,
 *   ending at `now`, the request's instant (`requestInstant`), which the cache keys by too.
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
	const current = bucketStart(now, range.unit, calendar);
	const back = range.includeCurrent ? range.last - 1 : range.last;
	return {
		from: shiftBucket(current, range.unit, -back, calendar),
		to: range.includeCurrent ? now : current,
	};
}

export function inSpan(instant: Micros, span: Span): boolean {
	return instant >= span.from && instant < span.to;
}

const isQuantum = (value: unknown): value is number =>
	typeof value === "number" && Number.isSafeInteger(value) && value > 0;

/** What is wrong with `cache.quantum`: it is a whole number of seconds, 1 or more, or absent. */
export const quantumProblems = (value: unknown): string[] =>
	value === undefined || isQuantum(value)
		? []
		: [
				`\`cache.quantum\` is ${typeof value === "number" ? value : typeof value}; it is a whole number of seconds, 1 or more.`,
			];

/** The one owner of now floored to the quantum, which the engine and the answer cache both read. */
export function requestInstant(now: Moment, quantumSeconds?: number): Micros {
	const at = momentMicros(now);
	if (quantumSeconds === undefined) return at;
	if (!isQuantum(quantumSeconds)) throw new RangeError(quantumProblems(quantumSeconds).join(""));
	const quantum = BigInt(quantumSeconds) * MICROS_PER_SECOND;
	return at - (((at % quantum) + quantum) % quantum);
}
