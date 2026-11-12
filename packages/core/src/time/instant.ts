import { type Civil, civilFromDays, daysFromCivil, daysInMonth } from "./civil";

/** Microseconds since 1970-01-01T00:00:00Z. Exact for every instant from year 1 to 9999. */
export type Micros = number;

export const MICROS_PER_SECOND = 1_000_000;
export const MICROS_PER_DAY = 86_400 * MICROS_PER_SECOND;

/**
 * The one grammar for text time: `YYYY-MM-DD`, `T` or a space, `hh:mm:ss`, an optional
 * fraction of 1 to 6 digits, then `Z` or `+hh:mm` / `-hh:mm`.
 */
const TEXT_TIME =
	/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,6}))?(Z|([+-])(\d{2}):(\d{2}))$/u;

type Fields = Civil & {
	hour: number;
	minute: number;
	second: number;
	micros: number;
	offset: number;
};

function fieldsOf(match: RegExpExecArray): Fields {
	const n = (i: number) => Number(match[i] ?? "0");
	const sign = match[9] === "-" ? -1 : 1;
	return {
		year: n(1),
		month: n(2),
		day: n(3),
		hour: n(4),
		minute: n(5),
		second: n(6),
		micros: Number((match[7] ?? "").padEnd(6, "0")),
		offset: match[8] === "Z" ? 0 : sign * (n(10) * 60 + n(11)),
	};
}

/** Every field in range: no 24:00, no second 60, a day that exists, an offset within 14:00. */
function inRange(f: Fields): boolean {
	const date = f.year >= 1 && f.month >= 1 && f.month <= 12 && f.day >= 1;
	const time = f.hour <= 23 && f.minute <= 59 && f.second <= 59;
	return date && time && f.day <= daysInMonth(f.year, f.month) && Math.abs(f.offset) <= 14 * 60;
}

/** The instant a text time names, or undefined when it does not fit the grammar exactly. */
export function parseTextTime(text: string): Micros | undefined {
	const match = TEXT_TIME.exec(text);
	if (!match) return undefined;
	const f = fieldsOf(match);
	if (!inRange(f)) return undefined;
	const seconds = ((daysFromCivil(f) * 24 + f.hour) * 60 + f.minute - f.offset) * 60 + f.second;
	return seconds * MICROS_PER_SECOND + f.micros;
}

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/u;

/** A `date` value: midnight of that day, as a day number. Undefined when it is not a real day. */
export function parseDate(text: string): number | undefined {
	const match = DATE_ONLY.exec(text);
	if (!match) return undefined;
	const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
	const real = month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month);
	return real ? daysFromCivil({ year, month, day }) : undefined;
}

/** An instant as text time in UTC, with all six fraction digits: the inverse of parseTextTime. */
export function formatTextTime(instant: Micros): string {
	const days = Math.floor(instant / MICROS_PER_DAY);
	const inDay = instant - days * MICROS_PER_DAY;
	const { year, month, day } = civilFromDays(days);
	const seconds = Math.floor(inDay / MICROS_PER_SECOND);
	const pad = (n: number, width = 2) => String(n).padStart(width, "0");
	const time = `${pad(Math.floor(seconds / 3600))}:${pad(Math.floor(seconds / 60) % 60)}:${pad(seconds % 60)}`;
	return `${pad(year, 4)}-${pad(month)}-${pad(day)}T${time}.${pad(inDay % MICROS_PER_SECOND, 6)}Z`;
}
