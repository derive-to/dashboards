// How long ago an instant was, in a few words, for a list of what just happened: "41 min. ago".
// Intl's own relative time writes it, in the reader's language.

const MINUTE = 60_000;

/** The units a time away is counted in, each up to where the next takes over; from a week, none. */
const UNITS = [
	{ unit: "minute", size: MINUTE, under: 60 },
	{ unit: "hour", size: 60 * MINUTE, under: 24 },
	{ unit: "day", size: 24 * 60 * MINUTE, under: 7 },
] as const;

/** A relative time format for each locale and way of counting, made once. */
const FORMATS = new Map<string, Intl.RelativeTimeFormat>();

function formatIn(locale: string | undefined, numeric: "always" | "auto") {
	const key = `${locale ?? ""}|${numeric}`;
	const made = FORMATS.get(key) ?? new Intl.RelativeTimeFormat(locale, { numeric, style: "short" });
	FORMATS.set(key, made);
	return made;
}

/**
 * How long before now an instant was, or how long after, in words: "now" inside a minute, then
 * whole minutes, hours and days, each rounded down so nothing is said to be older than it is.
 * Undefined from a week away: by then a date says more. Both are milliseconds.
 */
export function agoText(at: number, now: number, locale?: string): string | undefined {
	const away = Math.abs(at - now);
	if (away < MINUTE) return formatIn(locale, "auto").format(0, "second");
	const step = UNITS.find(({ size, under }) => away < size * under);
	if (step === undefined) return undefined;
	const count = Math.sign(at - now) * Math.floor(away / step.size);
	return formatIn(locale, "always").format(count, step.unit);
}
