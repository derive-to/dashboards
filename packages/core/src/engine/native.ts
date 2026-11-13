import type { Fragment } from "./sql";

/**
 * A time column stored in a type of its own. A time dimension compares as its text form, so a
 * filter on it is a test on `CAST(column AS text)`, which no index on the column answers. Text
 * equal to a value's own output form is the same as the column equal to that text read in its
 * type, so equality can also be asked of the column itself, and an index answers that.
 */
export type Native = { column: Fragment; type: "date" | "timestamp" | "timestamptz" };

const DATE = /^(\d{4})-(\d{2})-(\d{2})/u;
const CLOCK = / (\d{2}):(\d{2}):(\d{2})(?:\.\d{1,6})?/u;
const OFFSET = /([+-])(\d{2})(?::(\d{2}))?(?::(\d{2}))?$/u;
const SHAPES = {
	date: new RegExp(`${DATE.source}$`, "u"),
	timestamp: new RegExp(`${DATE.source}${CLOCK.source}$`, "u"),
	timestamptz: new RegExp(`${DATE.source}${CLOCK.source}${OFFSET.source}`, "u"),
} as const;

const leap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function dateValid(y: number, m: number, d: number): boolean {
	const days = m === 2 && leap(y) ? 29 : (DAYS[m - 1] ?? 0);
	return y >= 1 && m >= 1 && m <= 12 && d >= 1 && d <= days;
}

const within = (parts: readonly (string | undefined)[], max: readonly number[]) =>
	parts.every((p, i) => p === undefined || Number(p) <= (max[i] ?? 0));

/**
 * Whether `text` has the shape the column's type writes its values in (ISO dates, a space
 * before the time, an offset of whole hours, minutes or seconds) with every field in range, so
 * the database reads it in that type without an error. Text of any other shape is never a
 * value's text form, so its test needs nothing more.
 */
export function readsAs(type: Native["type"], text: string): boolean {
	const match = SHAPES[type].exec(text);
	if (match === null) return false;
	const [, y, mo, d, h, mi, s, , oh, om, os] = match;
	if (!dateValid(Number(y), Number(mo), Number(d))) return false;
	if (type === "date") return true;
	return within([h, mi, s], [23, 59, 59]) && within([oh, om, os], [15, 59, 59]);
}
