import type { Micros } from "./instant";

// Text time is read here with the grammar and whole-number arithmetic alone, so a browser that
// only places a bucket on an axis reads it without the calendar library the server buckets and
// moves times between zones with. `test/text-time.laws.test.ts` holds this reader to that
// library's on every text of a small world.

/**
 * The one grammar for text time, a contract with every SQL dialect: `YYYY-MM-DD`, `T` or a
 * space, `hh:mm:ss`, an optional fraction of 1 to 6 digits, then `Z`, `+hh:mm` / `-hh:mm`, or
 * `+hh` / `-hh` as Postgres prints a whole-hour offset (`2026-11-20 10:00:00+00`). A naive time
 * is the same without the offset.
 */
const TEXT_TIME =
	/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,6}))?(Z|[+-](\d{2})(?::(\d{2}))?)?$/u;

/** The grammar's own limits on a clock time and an offset: second 60 is no second. */
function inGrammar(match: RegExpExecArray): boolean {
	const n = (i: number) => Number(match[i] ?? "0");
	const offsetMinutes = n(9) * 60 + n(10);
	return n(4) <= 23 && n(5) <= 59 && n(6) <= 59 && offsetMinutes <= 14 * 60 && n(10) <= 59;
}

/** A text's fields when it fits the grammar, with an offset or without one as asked. */
export function matchTime(text: string, withOffset: boolean): RegExpExecArray | undefined {
	const match = TEXT_TIME.exec(text);
	if (match === null || (match[8] !== undefined) !== withOffset) return undefined;
	return inGrammar(match) ? match : undefined;
}

const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** Whether a year has a 29 February, in the one calendar every year is counted in. */
const isLeap = (year: number) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

/** How many days a month of a year has; none for a month that is not one. */
const daysIn = (year: number, month: number) =>
	month === 2 && isLeap(year) ? 29 : (MONTH_DAYS[month - 1] ?? 0);

/**
 * The days from 1970-01-01 to a calendar day, by counting: years in eras of 400, which all
 * have as many days, and months from March, so the leap day is the last day of its year.
 */
function daysFromEpoch(year: number, month: number, date: number): number {
	const counted = month <= 2 ? year - 1 : year;
	const era = Math.floor(counted / 400);
	const inEra = counted - era * 400;
	const inYear = Math.floor((153 * (month > 2 ? month - 3 : month + 9) + 2) / 5) + date - 1;
	const days = inEra * 365 + Math.floor(inEra / 4) - Math.floor(inEra / 100) + inYear;
	return era * 146_097 + days - 719_468;
}

const MICROS_PER_DAY = 86_400_000_000n;

/**
 * The instants the library holds: from the first of year 1 to the end of year 9999, UTC, `to`
 * excluded. Every one is exact; a stored value outside them is not one. Text time reads `to`
 * as well, so a range can end there and take in every instant.
 */
export const INSTANTS = {
	from: -62_135_596_800_000_000n,
	to: 253_402_300_800_000_000n,
	/** The two ends as text time: the end is 10000-01-01T00:00:00Z, written in four digits. */
	fromText: "0001-01-01T00:00:00Z",
	toText: "9999-12-31T10:00:00-14:00",
} as const;

/** Whether an instant is one the library holds (`INSTANTS`, `to` excluded). */
export const isInstant = (micros: Micros): boolean =>
	micros >= INSTANTS.from && micros < INSTANTS.to;

/** Whether an instant is one text time names: one the library holds, or the end of them all. */
const isNamed = (micros: Micros): boolean => isInstant(micros) || micros === INSTANTS.to;

/** A calendar day's first microsecond in UTC; undefined for a day that is not real (30 February). */
function dayStart(year: number, month: number, date: number): bigint | undefined {
	const real = date >= 1 && date <= daysIn(year, month);
	return real ? BigInt(daysFromEpoch(year, month, date)) * MICROS_PER_DAY : undefined;
}

/** The instant a text time names, or undefined when it does not fit the grammar exactly. */
function exactMicros(text: string): Micros | undefined {
	const match = matchTime(text, true);
	if (match === undefined) return undefined;
	const n = (i: number) => Number(match[i] ?? "0");
	const start = dayStart(n(1), n(2), n(3));
	if (start === undefined) return undefined;
	const offset = (match[8]?.startsWith("-") === true ? -1 : 1) * (n(9) * 60 + n(10));
	const seconds = (n(4) * 60 + n(5) - offset) * 60 + n(6);
	const micros = start + BigInt(seconds) * 1_000_000n + BigInt((match[7] ?? "").padEnd(6, "0"));
	return isNamed(micros) ? micros : undefined;
}

/** A text instant as exact whole microseconds; undefined when it names none (`INSTANTS`). */
export function parseTextTime(text: string): Micros | undefined {
	return exactMicros(text);
}

/** The last millisecond containing an included instant, for Intl to format in the viewer's zone.
 * The bounds are already resolved instants. No day arithmetic is involved, even across DST.
 */
export function lastIncludedMillisecond(range: { from: string; to: string }): number | undefined {
	const from = exactMicros(range.from);
	const until = exactMicros(range.to);
	if (from === undefined || until === undefined || from >= until) return undefined;
	const last = until - 1n;
	// BigInt division truncates toward zero; milliseconds before the epoch must round down.
	return Number(last / 1000n) - Number(last % 1000n < 0n);
}
