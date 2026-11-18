// A time bucket's edges come as text time, in core's one grammar for it: `YYYY-MM-DD`, `T` or a
// space, `hh:mm:ss`, an optional fraction of 1 to 6 digits, then `Z` or `+hh:mm` / `-hh:mm`.
// Core owns that grammar and reads it with Temporal, on the server, where times are bucketed
// and moved between zones. A chart in a browser only places a bucket on an axis, which the same
// grammar and `Date` do, so a chart tile brings no calendar library to the page.
// `text-time.laws.test.tsx` holds this reader to core's on every text of a small world.

const TEXT_TIME =
	/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,6}))?(?:Z|([+-])(\d{2}):(\d{2}))$/u;

/** The furthest an offset is from UTC, in minutes. */
const FURTHEST = 14 * 60;

/** A text time's fields as numbers: its day, its clock time, its fraction in microseconds, its offset in minutes. */
function fieldsOf(match: RegExpExecArray) {
	const n = (i: number) => Number(match[i] ?? "0");
	return {
		day: { year: n(1), month: n(2), date: n(3) },
		clock: { hour: n(4), minute: n(5), second: n(6) },
		micros: Number((match[7] ?? "").padEnd(6, "0")),
		offset: { minutes: (match[8] === "-" ? -1 : 1) * (n(9) * 60 + n(10)), odd: n(10) },
	};
}

type Fields = ReturnType<typeof fieldsOf>;

/** Whether a clock time and an offset are within the grammar's limits. */
const inGrammar = ({ clock, offset }: Fields) =>
	clock.hour <= 23 &&
	clock.minute <= 59 &&
	clock.second <= 59 &&
	Math.abs(offset.minutes) <= FURTHEST &&
	offset.odd <= 59;

/** A calendar day's first millisecond in UTC; undefined for a day that is not real (30 February). */
function dayStart({ year, month, date }: Fields["day"]): number | undefined {
	// Set field by field: `Date.UTC` reads the years 0 to 99 as 1900 to 1999.
	const day = new Date(0);
	day.setUTCFullYear(year, month - 1, date);
	const real =
		day.getUTCFullYear() === year && day.getUTCMonth() === month - 1 && day.getUTCDate() === date;
	return real ? day.getTime() : undefined;
}

/**
 * The instant a text time names, in milliseconds since 1970, its microseconds the fraction;
 * undefined when the text does not fit the grammar exactly or names no real time. It is core's
 * `parseTextTime` in milliseconds.
 */
export function millisOfText(text: string): number | undefined {
	const match = TEXT_TIME.exec(text);
	if (match === null) return undefined;
	const fields = fieldsOf(match);
	const start = dayStart(fields.day);
	if (start === undefined || !inGrammar(fields)) return undefined;
	const { hour, minute, second } = fields.clock;
	const seconds = ((hour * 60 + minute - fields.offset.minutes) * 60 + second) * 1000;
	// Whole microseconds first, as core counts them, so the two round alike past what a float holds.
	return Number(BigInt(start + seconds) * 1000n + BigInt(fields.micros)) / 1000;
}
