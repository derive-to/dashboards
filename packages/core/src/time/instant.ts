import { instantAt, Temporal } from "./temporal";
import { matchTime } from "./text-time";

// The reader of text time is in `text-time.ts`, which needs no calendar library; it is named
// here too, beside the readers that do.
export { parseTextTime } from "./text-time";

/** Microseconds since 1970-01-01T00:00:00Z. Exact for every instant from year 1 to 9999. */
export type Micros = number;

export const MICROS_PER_SECOND = 1_000_000;
export const MICROS_PER_HOUR = 3600 * MICROS_PER_SECOND;
export const MICROS_PER_DAY = 24 * MICROS_PER_HOUR;

/** A wall-clock time with no offset, as a naive timestamp column stores it. */
export function parseNaiveTime(text: string): Temporal.PlainDateTime | undefined {
	if (matchTime(text, false) === undefined) return undefined;
	try {
		return Temporal.PlainDateTime.from(text, { overflow: "reject" });
	} catch {
		return undefined;
	}
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/u;

/** A `date` value: a calendar day. Undefined when it is not a real day. */
export function parseDate(text: string): Temporal.PlainDate | undefined {
	if (!DATE_ONLY.test(text)) return undefined;
	try {
		return Temporal.PlainDate.from(text, { overflow: "reject" });
	} catch {
		return undefined;
	}
}

/** An instant as text time in UTC, with all six fraction digits: the inverse of parseTextTime. */
export function formatTextTime(instant: Micros): string {
	return instantAt(instant).toString({ fractionalSecondDigits: 6 });
}
