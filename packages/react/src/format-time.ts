import {
	type Grain,
	lastIncludedMillisecond,
	type ResolvedRange,
	textMillis,
} from "@derive-to/dashboards-core";

import type { Messages } from "./messages";

// Times as a person reads them: a bucket's label, an instant, and the bucket an instant starts.

/** The kit's one cache of date formats: a table would make one for every cell of a time column. */
const FORMATS = new Map<string, Intl.DateTimeFormat>();

/** A date format for a locale and a zone (the viewer's when none), made once. */
export function dateFormat(
	locale: string | undefined,
	options: Intl.DateTimeFormatOptions,
	timeZone?: string,
) {
	const key = `${locale ?? ""}|${timeZone ?? ""}|${JSON.stringify(options)}`;
	const cached = FORMATS.get(key);
	if (cached !== undefined) return cached;
	const made = new Intl.DateTimeFormat(locale, { timeZone, ...options });
	FORMATS.set(key, made);
	return made;
}

const DATE_LABEL = /^\d{4}-\d{2}-\d{2}$/u;
const HOUR_MS = 3_600_000;
const STYLES = {
	day: { month: "short", day: "numeric" },
	dated: { month: "short", day: "numeric", year: "numeric" },
	month: { month: "short", year: "numeric" },
	year: { year: "numeric" },
	hour: { dateStyle: "medium", timeStyle: "short" },
} as const;

function styleFor(grain: Grain, withYear = false): Intl.DateTimeFormatOptions {
	if (grain === "week" || grain === "day") return withYear ? STYLES.dated : STYLES.day;
	return STYLES[grain === "quarter" ? "month" : grain];
}

/**
 * Text time as the millisecond it falls in, read as core reads it (`parseTextTime`, through
 * `textMillis`); none for what core refuses (no "2026-02-30") and for a time with no offset.
 */
function instantOf(text: string): Date | undefined {
	const read = textMillis(text);
	return read === undefined || read.wall ? undefined : new Date(read.ms);
}

/** The hour format in a zone; none when the runtime's zone database does not know the zone. */
function hourClock(locale: string | undefined, timeZone: string | undefined) {
	try {
		return dateFormat(locale, STYLES.hour, timeZone);
	} catch (error) {
		if (error instanceof RangeError) return null;
		throw error;
	}
}

/**
 * An hour bucket's name in a zone: its date and clock time, plus the zone's short name at it
 * ("1:00 AM PDT", "1:00 AM PST") when the zone's clock reads that hour twice, as at the hour a
 * clock change repeats (core makes it two buckets), so the two never read alike. In a zone the
 * runtime does not know, the label (a UTC instant) is given back as sent.
 */
function nameHour(label: string, locale: string | undefined, timeZone: string | undefined) {
	const date = instantOf(label);
	const clock = hourClock(locale, timeZone);
	if (date === undefined || clock === null) return label;
	const name = clock.format(date);
	const at = date.getTime();
	if (clock.format(at - HOUR_MS) !== name && clock.format(at + HOUR_MS) !== name) return name;
	const zone = dateFormat(locale, { timeZoneName: "short" }, timeZone)
		.formatToParts(date)
		.find((part) => part.type === "timeZoneName")?.value;
	return zone === undefined ? name : `${name} ${zone}`;
}

/** How a bucket is named: in the dashboard's zone (an hour), and with its year (a day or week). */
export type BucketAt = { timeZone?: string | undefined; withYear?: boolean };

/**
 * A time bucket's label for a person, the one name every table and chart gives it: "Nov 2" for
 * a day or week, "Jun 2026" for a month or the month a (possibly fiscal) quarter starts. A date
 * label names a calendar date, so it is formatted as that date, not as an instant in any zone.
 * An hour's label is an instant, named in the zone (the viewer's when none) by `nameHour`.
 */
export function formatBucket(
	label: string,
	grain: Grain,
	locale?: string,
	at: BucketAt = {},
): string {
	if (grain === "hour") return nameHour(label, locale, at.timeZone);
	if (!DATE_LABEL.test(label)) return label;
	const [year = 0, month = 1, day = 1] = label.split("-").map(Number);
	const date = new Date(0);
	date.setUTCFullYear(year, month - 1, day);
	return dateFormat(locale, styleFor(grain, at.withYear), "UTC").format(date);
}

/** An instant (text time to the microsecond) as a date and time, in a zone (the dashboard's) or the viewer's own. */
export function formatInstant(text: string, locale?: string, timeZone?: string): string {
	const date = instantOf(text);
	return date === undefined ? text : dateFormat(locale, STYLES.hour, timeZone).format(date);
}

/**
 * The bucket an instant starts, named at its grain in a zone, as a chart names it: "Nov 9" for
 * a day or week, "Jul 2026" for a month, and a date with its clock time for an hour. A text
 * that is not a time is given back as it is, as `formatInstant` gives it.
 */
export function formatInstantAt(
	text: string,
	grain: Grain,
	locale?: string,
	timeZone?: string,
): string {
	const date = instantOf(text);
	return date === undefined ? text : dateFormat(locale, styleFor(grain), timeZone).format(date);
}

/** The included calendar days in a receipt, shared by tiles and every drill view. */
export function formatPeriod(
	range: ResolvedRange,
	format: { locale?: string | undefined; messages: Messages },
	timeZone: string | undefined,
): string {
	const last = lastIncludedMillisecond(range);
	if (last === undefined) return format.messages.noData;
	const first = new Date(range.from);
	const year = dateFormat(format.locale, STYLES.year, timeZone);
	const crossesYear = year.format(first) !== year.format(last);
	const day = dateFormat(format.locale, styleFor("day", crossesYear), timeZone);
	return format.messages.drillRange(day.format(first), day.format(last));
}
