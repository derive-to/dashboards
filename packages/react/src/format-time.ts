import {
	type Grain,
	lastIncludedMillisecond,
	type ResolvedRange,
} from "@derive-to/dashboards-core";

import type { Messages } from "./messages";

// Times as a person reads them: a bucket's label, an instant, and the bucket an instant starts.

/** Date formats by locale and style, made once: a table would make one for every cell of a time column. */
const FORMATS = new Map<string, Intl.DateTimeFormat>();

/** The date format for a locale and a style, made once. */
function dateFormat(locale: string | undefined, style: Intl.DateTimeFormatOptions) {
	const key = `${locale ?? ""}|${JSON.stringify(style)}`;
	const made = FORMATS.get(key) ?? new Intl.DateTimeFormat(locale, style);
	FORMATS.set(key, made);
	return made;
}

const DATE_LABEL = /^\d{4}-\d{2}-\d{2}$/u;

const BUCKET_FORMATS: Record<Exclude<Grain, "hour">, Intl.DateTimeFormatOptions> = {
	day: { month: "short", day: "numeric" },
	week: { month: "short", day: "numeric" },
	month: { month: "short", year: "numeric" },
	quarter: { month: "short", year: "numeric" },
	year: { year: "numeric" },
};

/**
 * A time bucket's label for a person: "Nov 2" for a day or week, "Jun 2026" for a month or
 * the month a (possibly fiscal) quarter starts. The label names a calendar date, so it is formatted as that date,
 * not as an instant in any zone. Hour labels stay as sent.
 */
export function formatBucket(
	label: string,
	grain: Grain,
	locale?: string,
	withYear = false,
): string {
	if (grain === "hour" || !DATE_LABEL.test(label)) return label;
	const [year = 0, month = 1, day = 1] = label.split("-").map(Number);
	const date = new Date(0);
	date.setUTCFullYear(year, month - 1, day);
	return dateFormat(locale, {
		...BUCKET_FORMATS[grain],
		...(withYear ? { year: "numeric" } : {}),
		timeZone: "UTC",
	}).format(date);
}

/** An instant (text time to the microsecond) as a date and time, in a zone (the dashboard's) or the viewer's own. */
export function formatInstant(text: string, locale?: string, timeZone?: string): string {
	const date = new Date(text.replace(/(\.\d{3})\d+/u, "$1"));
	if (Number.isNaN(date.getTime())) return text;
	return dateFormat(locale, {
		dateStyle: "medium",
		timeStyle: "short",
		...(timeZone === undefined ? {} : { timeZone }),
	}).format(date);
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
	const options =
		grain === "hour"
			? { dateStyle: "medium" as const, timeStyle: "short" as const }
			: BUCKET_FORMATS[grain];
	return dateFormat(locale, {
		...options,
		...(timeZone === undefined ? {} : { timeZone }),
	}).format(date);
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
	const year = dateFormat(format.locale, { year: "numeric", timeZone });
	const crossesYear = year.format(first) !== year.format(last);
	const day = dateFormat(format.locale, {
		...BUCKET_FORMATS.day,
		...(crossesYear && { year: "numeric" }),
		timeZone,
	});
	return format.messages.drillRange(day.format(first), day.format(last));
}
