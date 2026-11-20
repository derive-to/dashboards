import {
	type Grain,
	lastIncludedMillisecond,
	type ResolvedRange,
} from "@derive-to/dashboards-core";

import type { Messages } from "./messages";

// Times as a person reads them: a bucket's label, an instant, and the bucket an instant starts.

/** Date formats by locale and style, made once: a table would make one for every cell of a time column. */
const FORMATS = new Map<string, Intl.DateTimeFormat>();

const DATE_LABEL = /^\d{4}-\d{2}-\d{2}$/u;
const STYLES = {
	day: { month: "short", day: "numeric" },
	dated: { month: "short", day: "numeric", year: "numeric" },
	month: { month: "short", year: "numeric" },
	year: { year: "numeric" },
	hour: { dateStyle: "medium", timeStyle: "short" },
} as const;

function styleFor(grain: Grain, withYear = false): keyof typeof STYLES {
	if (grain === "week" || grain === "day") return withYear ? "dated" : "day";
	return grain === "quarter" ? "month" : grain;
}

function dateFormat(locale: string | undefined, style: keyof typeof STYLES, timeZone?: string) {
	const key = `${locale ?? ""}|${style}|${timeZone ?? ""}`;
	const cached = FORMATS.get(key);
	if (cached !== undefined) return cached;
	const made = new Intl.DateTimeFormat(locale, { ...STYLES[style], timeZone });
	FORMATS.set(key, made);
	return made;
}

/**
 * A time bucket's label for a person: "Nov 2" for a day or week, "Jun 2026" for a month or
 * the month a (possibly fiscal) quarter starts. The label names a calendar date, so it is formatted as that date,
 * not as an instant in any zone. An hour's label is the instant it starts, never a date: it is
 * written as its date and clock time, here in the reader's own zone. `bucketText` writes it in
 * the zone the answer's days are cut in, which is what a dashboard shows.
 */
export function formatBucket(
	label: string,
	grain: Grain,
	locale?: string,
	withYear = false,
): string {
	if (grain === "hour") return formatInstantAt(label, grain, locale);
	if (!DATE_LABEL.test(label)) return label;
	const [year = 0, month = 1, day = 1] = label.split("-").map(Number);
	const date = new Date(0);
	date.setUTCFullYear(year, month - 1, day);
	return dateFormat(locale, styleFor(grain, withYear), "UTC").format(date);
}

/**
 * A time bucket's label in a cell's format: an hour as its date and clock time in the zone the
 * format carries (the one the answer's days are cut in), any other bucket by its date.
 */
export const bucketText = (
	label: string,
	grain: Grain,
	format: { locale?: string | undefined; timeZone?: string | undefined },
): string =>
	grain === "hour"
		? formatInstantAt(label, grain, format.locale, format.timeZone)
		: formatBucket(label, grain, format.locale);

/** An instant (text time to the microsecond) as a date and time, in a zone (the dashboard's) or the viewer's own. */
export function formatInstant(text: string, locale?: string, timeZone?: string): string {
	const date = new Date(text.replace(/(\.\d{3})\d+/u, "$1"));
	if (Number.isNaN(date.getTime())) return text;
	return dateFormat(locale, "hour", timeZone).format(date);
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
	const date = new Date(text.replace(/(\.\d{3})\d+/u, "$1"));
	if (Number.isNaN(date.getTime())) return text;
	return dateFormat(locale, styleFor(grain), timeZone).format(date);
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
	const year = dateFormat(format.locale, "year", timeZone);
	const crossesYear = year.format(first) !== year.format(last);
	const day = dateFormat(format.locale, styleFor("day", crossesYear), timeZone);
	return format.messages.drillRange(day.format(first), day.format(last));
}
