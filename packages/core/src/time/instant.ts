import { instantAt, microsOf, Temporal } from "./temporal";

/** Microseconds since 1970-01-01T00:00:00Z. Exact for every instant from year 1 to 9999. */
export type Micros = number;

export const MICROS_PER_SECOND = 1_000_000;
export const MICROS_PER_HOUR = 3600 * MICROS_PER_SECOND;
export const MICROS_PER_DAY = 24 * MICROS_PER_HOUR;

/**
 * The one grammar for text time, a contract with every SQL dialect: `YYYY-MM-DD`, `T` or a
 * space, `hh:mm:ss`, an optional fraction of 1 to 6 digits, then `Z` or `+hh:mm` / `-hh:mm`.
 * A naive time is the same without the offset.
 */
const TEXT_TIME =
	/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,6}))?(Z|[+-](\d{2}):(\d{2}))?$/u;

/**
 * Fields Temporal would accept differently: it reads second 60 as 59, so the grammar's own
 * limits are checked first. Temporal checks the date itself.
 */
function inGrammar(match: RegExpExecArray): boolean {
	const n = (i: number) => Number(match[i] ?? "0");
	const offsetMinutes = n(9) * 60 + n(10);
	return n(4) <= 23 && n(5) <= 59 && n(6) <= 59 && offsetMinutes <= 14 * 60 && n(10) <= 59;
}

function matchTime(text: string, withOffset: boolean): RegExpExecArray | undefined {
	const match = TEXT_TIME.exec(text);
	if (match === null || (match[8] !== undefined) !== withOffset) return undefined;
	return inGrammar(match) ? match : undefined;
}

/** The instant a text time names, or undefined when it does not fit the grammar exactly. */
export function parseTextTime(text: string): Micros | undefined {
	if (matchTime(text, true) === undefined) return undefined;
	try {
		return microsOf(Temporal.Instant.from(text));
	} catch {
		return undefined;
	}
}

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
