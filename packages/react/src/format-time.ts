import {
	type Grain,
	lastIncludedMillisecond,
	parseTextTime,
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
	zone: { timeZoneName: "short" },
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
 * not as an instant in any zone. An hour's label is the instant it starts, not a date, and
 * there is no zone here to read it in: it stays as sent. `bucketText` writes it in a zone.
 */
export function formatBucket(
	label: string,
	grain: Grain,
	locale?: string,
	withYear = false,
): string {
	if (grain === "hour") return label;
	if (!DATE_LABEL.test(label)) return label;
	const [year = 0, month = 1, day = 1] = label.split("-").map(Number);
	const date = new Date(0);
	date.setUTCFullYear(year, month - 1, day);
	return dateFormat(locale, styleFor(grain, withYear), "UTC").format(date);
}

/**
 * A time bucket's label in a cell's format: an hour as its date and clock time in the zone the
 * format carries (the one the answer's days are cut in), any other bucket by its date. An hour
 * with no zone to read it in stays as sent: read in whatever zone the code runs in, a server
 * and a browser would write it differently. So does an hour in a zone that is none, and a
 * label that is not a time.
 */
export function bucketText(
	label: string,
	grain: Grain,
	format: { locale?: string | undefined; timeZone?: string | undefined },
): string {
	if (grain !== "hour") return formatBucket(label, grain, format.locale);
	const instant = format.timeZone === undefined ? undefined : hourInstant(label);
	if (instant === undefined) return label;
	try {
		return hourText(instant, format.locale, format.timeZone);
	} catch (failure) {
		// A zone that is none (Intl refuses it): the hour as sent, not a tile that does not draw.
		if (failure instanceof RangeError) return label;
		throw failure;
	}
}

/**
 * An hour's label as an instant, read by the one grammar text time has (`parseTextTime`). A
 * label that names no zone of its own ("2026-03-11 12:00:00", as a host's own rows may carry)
 * is read as UTC: read on the wall of the machine that draws it, a server and a browser would
 * write different hours. A label that is not a time is no instant, and stays as sent.
 */
function hourInstant(label: string): Date | undefined {
	const micros = parseTextTime(label) ?? parseTextTime(`${label}Z`);
	return micros === undefined ? undefined : new Date(Number(micros / 1000n));
}

/**
 * How far a clock is ever set back: an hour nearly everywhere, half an hour on Lord Howe
 * Island. A wall time read again that much earlier or later is one a clock change repeats.
 */
const SET_BACK_MS = [3_600_000, 1_800_000].flatMap((by) => [-by, by]);

/** The zone's short name at an instant ("EDT"), in the locale; none when Intl gives none. */
const zoneName = (date: Date, locale?: string, timeZone?: string) =>
	dateFormat(locale, "zone", timeZone)
		.formatToParts(date)
		.find((part) => part.type === "timeZoneName")?.value;

/**
 * An hour as its date and clock time on the wall. The hour a clock change repeats reads twice
 * alike there ("Nov 1, 2026, 1:00 AM"), so each of the two also says its zone's short name at
 * its instant ("1:00 AM EDT", "1:00 AM EST"); every other hour says the wall time alone.
 */
function hourText(date: Date, locale?: string, timeZone?: string): string {
	const wall = dateFormat(locale, "hour", timeZone);
	const text = wall.format(date);
	const repeated = SET_BACK_MS.some((by) => wall.format(new Date(date.getTime() + by)) === text);
	const zone = repeated ? zoneName(date, locale, timeZone) : undefined;
	return zone === undefined ? text : `${text} ${zone}`;
}

/** An instant (text time to the microsecond) as a date and time, in a zone (the dashboard's) or the viewer's own. */
export function formatInstant(text: string, locale?: string, timeZone?: string): string {
	const date = new Date(text.replace(/(\.\d{3})\d+/u, "$1"));
	if (Number.isNaN(date.getTime())) return text;
	return dateFormat(locale, "hour", timeZone).format(date);
}

/**
 * The bucket an instant starts, named at its grain in a zone, as a chart names it: "Nov 9" for
 * a day or week, "Jul 2026" for a month, and a date with its clock time for an hour, with its
 * zone's short name where a clock change repeats that hour. A text that is not a time is given
 * back as it is, as `formatInstant` gives it.
 */
export function formatInstantAt(
	text: string,
	grain: Grain,
	locale?: string,
	timeZone?: string,
): string {
	const date = new Date(text.replace(/(\.\d{3})\d+/u, "$1"));
	if (Number.isNaN(date.getTime())) return text;
	if (grain === "hour") return hourText(date, locale, timeZone);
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
