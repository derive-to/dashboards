import {
	type Grain,
	isDateOnly,
	lastIncludedMillisecond,
	parseTextTime,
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
const STYLES = {
	day: { month: "short", day: "numeric" },
	dated: { month: "short", day: "numeric", year: "numeric" },
	month: { month: "short", year: "numeric" },
	year: { year: "numeric" },
	minute: { dateStyle: "medium", timeStyle: "short" },
	hour: { dateStyle: "medium", timeStyle: "short" },
	clock: { hour: "numeric", minute: "numeric" },
	zone: { timeZoneName: "short" },
	wall: {
		year: "numeric",
		month: "numeric",
		day: "numeric",
		hour: "numeric",
		minute: "numeric",
		second: "numeric",
		hourCycle: "h23",
	},
} as const;

function styleFor(grain: Grain, withYear = false): Intl.DateTimeFormatOptions {
	if (grain === "week" || grain === "day") return withYear ? STYLES.dated : STYLES.day;
	return STYLES[grain === "quarter" ? "month" : grain];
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
 * A text as an instant, for every namer here: a time by the one grammar text time has, one
 * that names no zone read as UTC (`hourInstant`); else a calendar date alone, which is its
 * first instant in UTC, read as core reads a date (`textMillis`). Anything else is no instant:
 * what core refuses ("2026-02-30") comes back as it was sent.
 */
export function instantOf(text: string): Date | undefined {
	const timed = hourInstant(text);
	if (timed !== undefined || !DATE_LABEL.test(text)) return timed;
	const day = textMillis(text);
	return day === undefined ? undefined : new Date(day.ms);
}

const DAY_MS = 86_400_000;

/** A zone's offset from UTC at an instant, in milliseconds, read off the wall clock Intl gives there. */
function offsetAt(date: Date, timeZone?: string): number {
	const parts = dateFormat("en-US", STYLES.wall, timeZone).formatToParts(date);
	const read = (type: Intl.DateTimeFormatPartTypes) =>
		Number(parts.find((part) => part.type === type)?.value ?? 0);
	const wall = Date.UTC(
		read("year"),
		read("month") - 1,
		read("day"),
		read("hour"),
		read("minute"),
		read("second"),
	);
	return wall - Math.floor(date.getTime() / 1000) * 1000;
}

/** An instant as data: its date and time in a zone, with the offset that tells a repeated hour apart. */
export function zonedText(text: string, timeZone: string): string {
	const date = hourInstant(text);
	if (date === undefined) return text;
	const offset = Math.round(offsetAt(date, timeZone) / 60_000);
	const wall = new Date(date.getTime() + offset * 60_000).toISOString().slice(0, 16);
	const two = (n: number) => String(n).padStart(2, "0");
	const away = Math.abs(offset);
	return `${wall}${offset < 0 ? "-" : "+"}${two(Math.floor(away / 60))}:${two(away % 60)}`;
}

/** Whether each UTC day asked of a zone is steady (`steady`), kept: every hour of a day asks the same. */
const STEADY = new Map<string, Map<number, boolean>>();
const DAYS_KEPT = 4096;

/**
 * Whether no clock changes within a day either side of an instant: its zone's offset is the
 * same at the midnights around it. Nearly every hour of a year is so, and is named by one
 * format of its own with no look at its neighbours.
 */
function steady(date: Date, timeZone?: string): boolean {
	const day = Math.floor(date.getTime() / DAY_MS);
	const zone = timeZone ?? "";
	const days = STEADY.get(zone) ?? new Map<number, boolean>();
	const kept = days.get(day);
	if (kept !== undefined) return kept;
	const [first = 0, ...rest] = [day - 1, day, day + 1, day + 2].map((other) =>
		offsetAt(new Date(other * DAY_MS), timeZone),
	);
	const calm = rest.every((offset) => offset === first);
	if (days.size >= DAYS_KEPT) days.clear();
	days.set(day, calm);
	STEADY.set(zone, days);
	return calm;
}

/**
 * Where an instant's twin would be, if a clock change repeats its wall time: as far before it
 * as the clock was set back in the day before, and as far after it as the clock is set back in
 * the day after. Whatever the zone sets its clock back by: an hour nearly everywhere, half an
 * hour on Lord Howe Island, two hours at Troll station. No clock change near, no twin.
 */
function twinsOf(date: Date, timeZone?: string): Date[] {
	const at = offsetAt(date, timeZone);
	const before = offsetAt(new Date(date.getTime() - DAY_MS), timeZone) - at;
	const after = at - offsetAt(new Date(date.getTime() + DAY_MS), timeZone);
	return [-Math.max(0, before), Math.max(0, after)]
		.filter((by) => by !== 0)
		.map((by) => new Date(date.getTime() + by));
}

/** The zone's short name at an instant ("EDT"), in the locale; none when Intl gives none. */
const zoneName = (date: Date, locale?: string, timeZone?: string) =>
	dateFormat(locale, STYLES.zone, timeZone)
		.formatToParts(date)
		.find((part) => part.type === "timeZoneName")?.value;

/**
 * An hour as its date and clock time on the wall. The hour a clock change repeats reads twice
 * alike there ("Nov 1, 2026, 1:00 AM"), so each of the two also says its zone's short name at
 * its instant ("1:00 AM EDT", "1:00 AM EST"), however far the clock is set back; every other
 * hour says the wall time alone.
 */
function hourText(date: Date, locale?: string, timeZone?: string): string {
	const wall = dateFormat(locale, STYLES.hour, timeZone);
	const text = wall.format(date);
	if (steady(date, timeZone)) return text;
	const repeated = twinsOf(date, timeZone).some((twin) => wall.format(twin) === text);
	const zone = repeated ? zoneName(date, locale, timeZone) : undefined;
	return zone === undefined ? text : `${text} ${zone}`;
}

/**
 * An hour bucket's name in a zone, the one name every table, list, drill and chart gives it:
 * its date and clock time there, with the zone's short name where a clock change repeats the
 * hour (`hourText`). With no zone to read it in it stays as sent: read in whatever zone the
 * code runs in, a server and a browser would write it differently. So does an hour in a zone
 * that is none, and a label that is not a time.
 */
function nameHour(label: string, locale: string | undefined, timeZone: string | undefined) {
	const instant = timeZone === undefined ? undefined : hourInstant(label);
	if (instant === undefined) return label;
	try {
		return hourText(instant, locale, timeZone);
	} catch (failure) {
		// A zone that is none (Intl refuses it): the hour as sent, not a tile that does not draw.
		if (failure instanceof RangeError) return label;
		throw failure;
	}
}

/** How a bucket is named: in the dashboard's zone (an hour), and with its year (a day or week). */
export type BucketAt = { timeZone?: string | undefined; withYear?: boolean };

/**
 * A time bucket's label for a person, the one name every table and chart gives it: "Nov 2" for
 * a day or week, "Jun 2026" for a month or the month a (possibly fiscal) quarter starts. A date
 * label names a calendar date, so it is formatted as that date, not as an instant in any zone.
 * An hour's label is an instant, named in the zone given by `nameHour`, and left as sent with
 * none.
 */
export function formatBucket(
	label: string,
	grain: Grain,
	locale?: string,
	at: BucketAt = {},
): string {
	if (grain === "hour" || grain === "minute") return nameHour(label, locale, at.timeZone);
	if (!isDateOnly(label)) return label;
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
 * a day or week, "Jul 2026" for a month, and a date with its clock time for an hour, with its
 * zone's short name where a clock change repeats that hour. A time that names no zone of its
 * own is read as UTC, never in the zone the code runs in. A text that is not a time is given
 * back as it is, as `formatInstant` gives it.
 */
export function formatInstantAt(
	text: string,
	grain: Grain,
	locale?: string,
	zone?: string | BucketAt,
): string {
	const { timeZone, withYear } = typeof zone === "string" ? { timeZone: zone } : (zone ?? {});
	const date = instantOf(text);
	if (date === undefined) return text;
	if (grain === "hour" || grain === "minute") return hourText(date, locale, timeZone);
	return dateFormat(locale, styleFor(grain, withYear), timeZone).format(date);
}

/** Whether dates in a receipt need their years to distinguish its calendar years. */
export function spansYears(range: ResolvedRange | undefined, timeZone: string | undefined) {
	if (!range) return false;
	const first = instantOf(range.from);
	const last = lastIncludedMillisecond(range);
	const year = dateFormat("en-US", STYLES.year, timeZone);
	return first !== undefined && last !== undefined && year.format(first) !== year.format(last);
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/u;

/**
 * The days of a span a note is on (`to` not included): its first day to its last, or the one
 * day. A span given as dates (YYYY-MM-DD) names days, not instants, so it reads the same in every
 * zone; one given as instants reads in the tile's zone.
 */
export function formatSpan(
	range: { from: string; to: string },
	format: { locale?: string | undefined; messages: Messages },
	timeZone: string | undefined,
): string {
	if (!DATE_ONLY.test(range.from) || !DATE_ONLY.test(range.to))
		return formatPeriod(range, format, timeZone);
	return formatPeriod(
		{ from: `${range.from}T00:00:00Z`, to: `${range.to}T00:00:00Z` },
		format,
		"UTC",
	);
}

/**
 * Whether a range is read off the clock rather than by its days: a day long at most, and starting
 * after midnight. A day so far, which starts at midnight, is named by its date.
 */
function withinDay(range: ResolvedRange, first: Date, timeZone: string | undefined): boolean {
	const end = instantOf(range.to);
	if (end === undefined || end.getTime() - first.getTime() > DAY_MS) return false;
	const wall = dateFormat("en-US", STYLES.wall, timeZone).formatToParts(first);
	return wall.some(
		({ type, value }) => (type === "hour" || type === "minute") && Number(value) > 0,
	);
}

/**
 * The included calendar days in a receipt, shared by tiles and every drill view: its first day
 * to its last, or the one day when it is one ("Nov 1", not "Nov 1 to Nov 1"). A window of the
 * last hours or minutes is named by its times ("Nov 1, 10:20 AM to 11:20 AM").
 */
export function formatPeriod(
	range: ResolvedRange,
	format: { locale?: string | undefined; messages: Messages },
	timeZone: string | undefined,
): string {
	const last = lastIncludedMillisecond(range);
	const first = instantOf(range.from);
	if (last === undefined || first === undefined) return format.messages.noData;
	const year = dateFormat(format.locale, STYLES.year, timeZone);
	const crossesYear = year.format(first) !== year.format(last);
	const day = dateFormat(format.locale, styleFor("day", crossesYear), timeZone);
	const [from, to] = [day.format(first), day.format(last)];
	if (withinDay(range, first, timeZone)) {
		const timed = { ...styleFor("day", crossesYear), ...STYLES.clock };
		const end = dateFormat(format.locale, from === to ? STYLES.clock : timed, timeZone);
		return format.messages.drillRange(
			dateFormat(format.locale, timed, timeZone).format(first),
			end.format(instantOf(range.to)),
		);
	}
	return from === to ? from : format.messages.drillRange(from, to);
}
