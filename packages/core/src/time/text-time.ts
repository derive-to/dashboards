import type { Micros } from "./instant";

// Text time is read here with the grammar and whole-number arithmetic alone, so a browser that
// only places a bucket on an axis reads it without the calendar library the server buckets and
// moves times between zones with. `test/text-time.laws.test.ts` holds this reader to that
// library's on every text of a small world.

export const MICROS_PER_SECOND = 1_000_000n;
export const MICROS_PER_MINUTE = 60n * MICROS_PER_SECOND;
export const MICROS_PER_HOUR = 60n * MICROS_PER_MINUTE;
export const MICROS_PER_DAY = 24n * MICROS_PER_HOUR;

/**
 * The one grammar for text time, a contract with every SQL dialect: RFC 3339 section 5.6 (`T`,
 * `t` or a space, a fraction of any length, `Z` or `z`) and Postgres's `+hh` offset of whole
 * hours (`2026-11-20 10:00:00+00`). A naive time is the same without the offset.
 */
const TEXT_TIME =
	/^(\d{4})-(\d{2})-(\d{2})[Tt ](\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?([Zz]|[+-](\d{2})(?::(\d{2}))?)?$/u;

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

/** Whether a day is real (no 30 February): the one owner of month lengths (`laws/calendar-day`). */
export function isRealDay(year: number, month: number, date: number): boolean {
	const days = month === 2 && isLeap(year) ? 29 : (MONTH_DAYS[month - 1] ?? 0);
	return Number.isInteger(date) && date >= 1 && date <= days;
}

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
	const real = isRealDay(year, month, date);
	return real ? BigInt(daysFromEpoch(year, month, date)) * MICROS_PER_DAY : undefined;
}

/** The microsecond a matched text time falls in, its fraction past six digits cut; a naive one as at UTC. */
function microsOf(match: RegExpExecArray): Micros | undefined {
	const n = (i: number) => Number(match[i] ?? "0");
	const start = dayStart(n(1), n(2), n(3));
	if (start === undefined) return undefined;
	const offset = (match[8]?.startsWith("-") === true ? -1 : 1) * (n(9) * 60 + n(10));
	const seconds = (n(4) * 60 + n(5) - offset) * 60 + n(6);
	const fraction = BigInt((match[7] ?? "").slice(0, 6).padEnd(6, "0"));
	return start + BigInt(seconds) * MICROS_PER_SECOND + fraction;
}

/** The microsecond a text time's instant falls in, its fraction past six digits cut. */
function textMicros(text: string): Micros | undefined {
	const match = matchTime(text, true);
	return match === undefined ? undefined : microsOf(match);
}

/** Microseconds as the millisecond they fall in, rounded down before the epoch as after it. */
const millisOf = (micros: Micros): number => Number(micros / 1000n) - Number(micros % 1000n < 0n);

/** A date with no time, as a `date` column gives it (`2026-09-30`). */
export const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/u;

/** Whether text is a date with no time (`DATE_ONLY`): a calendar day, not an instant. */
export const isDateOnly = (text: string): boolean => DATE_ONLY.test(text);

/**
 * Text as milliseconds a browser can place, by the grammar alone: a text time's instant, or the
 * wall time a naive time or a date (its midnight) names, held as if it were UTC, with `wall` set
 * so the reader places it in its zone. None for text the grammar refuses or no real day.
 */
export function textMillis(text: string): { ms: number; wall: boolean } | undefined {
	const instant = parseTextTime(text);
	if (instant !== undefined) return { ms: millisOf(instant), wall: false };
	const match = matchTime(DATE_ONLY.test(text) ? `${text}T00:00:00` : text, false);
	const wall = match === undefined ? undefined : microsOf(match);
	return wall === undefined ? undefined : { ms: millisOf(wall), wall: true };
}

/** A text instant as the whole microsecond it falls in (cut, never rounded); none outside `INSTANTS`. */
export function parseTextTime(text: string): Micros | undefined {
	const micros = textMicros(text);
	return micros !== undefined && isNamed(micros) ? micros : undefined;
}

/** A range's end: the first whole microsecond at or after its instant, so the range stays exact. */
export function parseRangeEnd(text: string): Micros | undefined {
	const micros = textMicros(text);
	if (micros === undefined) return undefined;
	const up = micros + BigInt(/\.\d{6}\d*[1-9]/u.test(text));
	return isNamed(up) ? up : undefined;
}

/** The last millisecond containing an included instant, for Intl to format in the viewer's zone.
 * The bounds are already resolved instants. No day arithmetic is involved, even across DST.
 */
export function lastIncludedMillisecond(range: { from: string; to: string }): number | undefined {
	const from = parseRangeEnd(range.from);
	const until = parseRangeEnd(range.to);
	if (from === undefined || until === undefined || from >= until) return undefined;
	return millisOf(until - 1n);
}

/**
 * A calendar day's midnight as milliseconds held as if UTC, by counting, for any year (`Date.UTC`
 * reads years 0 to 99 as 1900 to 1999). A day that is not real is held to the last of its
 * month: 31 February is 28 or 29 February. Months past 12 run into the years after.
 */
export function dateMillis(year: number, month: number, date: number): number {
	const months = year * 12 + month - 1;
	const [y, m] = [Math.floor(months / 12), (months % 12) + 1];
	const last = [31, 30, 29, 28].find((day) => isRealDay(y, m, day)) ?? 28;
	return daysFromEpoch(y, m, Math.min(date, last)) * DAY_MS;
}

const DAY_MS = 86_400_000;

/**
 * A zone's offset from UTC at an instant, in ms east, from Intl's `GMT±hh:mm` or `GMT±hh:mm:ss`
 * (a local mean time keeps its seconds: Africa/Monrovia was 44:30 behind until 1972). Intl
 * writes a zero offset as `GMT` alone. A zone the runtime does not know throws a RangeError.
 */
function offsetIn(zone: string): (ms: number) => number {
	const format = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "longOffset" });
	return (ms) => {
		const name = format.formatToParts(ms).find((p) => p.type === "timeZoneName")?.value;
		const found = /^GMT([+-])(\d{2}):(\d{2})(?::(\d{2}))?$/u.exec(name ?? "");
		if (found === null) return 0;
		const seconds = (Number(found[2]) * 60 + Number(found[3])) * 60 + Number(found[4] ?? "0");
		return (found[1] === "-" ? -1000 : 1000) * seconds;
	};
}

/**
 * Wall time in a zone by Intl alone, so a browser places a bucket without the calendar library
 * (`resolveNaive`, `startOfDate`). A wall time is ms held as if UTC. `instant` is the instant it
 * names as a column with `earlier` and `shift_forward` reads it: a time a clock change repeats is
 * its first, one it skips is moved on by the gap. `dayStart` is a midnight's day's first instant,
 * as `startOfDate` has it. The charts' `laws/buckets` holds both to the calendar library's.
 */
export function wallClock(zone: string): {
	instant: (wall: number) => number;
	dayStart: (midnight: number) => number;
} {
	const offset = offsetIn(zone);
	const named = (wall: number) => [wall - offset(wall - DAY_MS), wall - offset(wall + DAY_MS)];
	const real = (wall: number) => named(wall).filter((ms) => ms + offset(ms) === wall);
	const instant = (wall: number) => {
		const found = real(wall);
		return found.length > 0 ? Math.min(...found) : Math.max(...named(wall));
	};
	return {
		instant,
		dayStart: (midnight) => {
			const found = real(midnight);
			const [first, again] = [Math.min(...found), Math.max(...found)];
			if (found.length === 0 || first === again) return instant(midnight);
			// Midnight comes twice: the day starts at the second when the first is the day before's.
			const before = again - 1 + offset(again - 1);
			return Math.floor(before / DAY_MS) === Math.floor(midnight / DAY_MS) ? first : again;
		},
	};
}
