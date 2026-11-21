import { said } from "../data/format";
import type { Bucket, Grain, TimeX } from "../data/types";

// What a bucket's name says of the calendar. A day or longer bucket is named by the local date
// it starts on, so its parts are read from the name and no zone is needed; an hour bucket is an
// instant, read in the zone the chart was given.

/** A bucket's start on the calendar. `weekday` is 0 for Sunday. */
export type Parts = { year: number; month: number; day: number; hour: number; weekday: number };

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/u;

const DAY = 86_400_000;

/** The calendar parts of each bucket, in the buckets' order. */
export function partsOf(x: TimeX): Parts[] {
	let zoned: ReturnType<typeof zonedParts> | undefined;
	return x.buckets.map((bucket) => {
		const date = dateParts(bucket.label);
		if (date !== undefined) return date;
		zoned ??= zonedParts(x.zone);
		return zoned(bucket.from);
	});
}

function dateParts(label: string): Parts | undefined {
	const found = DATE.exec(label);
	if (found === null) return undefined;
	const [year, month, day] = [Number(found[1]), Number(found[2]), Number(found[3])];
	const weekday = asDate({ year, month, day, hour: 0 }).getUTCDay();
	return { year, month, day, hour: 0, weekday };
}

/** Reads an instant's parts in a zone (UTC when none is given). */
function zonedParts(zone: string | undefined): (ms: number) => Parts {
	const format = new Intl.DateTimeFormat("en-US", {
		timeZone: zone ?? "UTC",
		year: "numeric",
		month: "numeric",
		day: "numeric",
		hour: "numeric",
		hourCycle: "h23",
		weekday: "short",
	});
	const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
	return (ms) => {
		const parts = new Map<string, string>(
			format.formatToParts(new Date(ms)).map((p) => [p.type, p.value]),
		);
		const number = (type: string) => Number(parts.get(type) ?? 0);
		return {
			year: number("year"),
			month: number("month"),
			day: number("day"),
			hour: number("hour"),
			weekday: days.indexOf(parts.get("weekday") ?? "Sun"),
		};
	};
}

/** A zone's offset from UTC at an instant, in ms east; a zone the runtime does not know throws. */
function offsetIn(zone: string): (ms: number) => number {
	if (zone === "UTC") return () => 0;
	const format = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "longOffset" });
	return (ms) => {
		const name = format.formatToParts(new Date(ms)).find((p) => p.type === "timeZoneName");
		const found = /([+-])(\d{2}):(\d{2})/u.exec(name?.value ?? "");
		if (found === null) return 0;
		return (found[1] === "-" ? -60_000 : 60_000) * (Number(found[2]) * 60 + Number(found[3]));
	};
}

/**
 * The instant a wall time (held as if it were UTC) names in a zone, as core resolves a naive
 * time (`laws/buckets`): a time a clock change repeats is its first; one it skips is moved on by
 * the gap, so a day that skips its midnight starts when the clocks move.
 */
export function wallInstants(zone: string): (wall: number) => number {
	const offset = offsetIn(zone);
	return (wall) => {
		const named = [wall - offset(wall - DAY), wall - offset(wall + DAY)];
		const real = named.filter((ms) => ms + offset(ms) === wall);
		return real.length > 0 ? Math.min(...real) : Math.max(...named);
	};
}

/** The parts as a date Intl can format: the wall time, held as if it were UTC. */
function asDate(p: Omit<Parts, "weekday">): Date {
	const date = new Date(0);
	date.setUTCFullYear(p.year, p.month - 1, p.day);
	date.setUTCHours(p.hour);
	return date;
}

/**
 * Writes calendar parts in a locale. Making a date formatter is slow (a chart of ninety days
 * would make hundreds), so a writer makes each form it is asked for once and keeps it for as
 * long as the writer is: one writer serves all of one axis, or all of one chart's titles.
 */
export type DateWriter = {
	text: (parts: Parts, options: Intl.DateTimeFormatOptions) => string;
	range: (from: Parts, to: Date, options: Intl.DateTimeFormatOptions) => string;
};

/** A writer of calendar parts in a locale; the runtime's own when left out. */
export function dateWriter(locale?: string): DateWriter {
	// Each form is one of the few written below, so the form itself is the key.
	const made = new Map<Intl.DateTimeFormatOptions, Intl.DateTimeFormat>();
	const formatOf = (options: Intl.DateTimeFormatOptions) => {
		const kept = made.get(options);
		if (kept !== undefined) return kept;
		const format = new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" });
		made.set(options, format);
		return format;
	};
	return {
		text: (parts, options) => formatOf(options).format(asDate(parts)),
		range: (from, to, options) => formatOf(options).formatRange(asDate(from), to),
	};
}

/** The forms a date is written in: each one object, which a writer keeps its formatter by. */
const FORMS = {
	year: { year: "numeric" },
	month: { month: "short" },
	monthYear: { month: "short", year: "numeric" },
	day: { day: "numeric" },
	monthDay: { month: "short", day: "numeric" },
	hour: { hour: "numeric" },
	week: { month: "short", day: "numeric", year: "numeric" },
} as const satisfies Record<string, Intl.DateTimeFormatOptions>;

/** How fine a tick's label is: an hour, a day, a month or a year. */
export type TickKind = "hour" | "day" | "month" | "year";

/**
 * A tick's label, as short as its neighbours allow: a day reads "4" after "Nov 3", a month
 * "Feb" after "Jan 2026". `before` is the tick before it, when there is one.
 */
export function tickText(
	kind: TickKind,
	at: { parts: Parts; before?: Parts },
	write: DateWriter,
): string {
	const { parts, before } = at;
	const newYear = before === undefined || before.year !== parts.year;
	const newMonth = newYear || before.month !== parts.month;
	if (kind === "year") return write.text(parts, FORMS.year);
	if (kind === "month") return write.text(parts, newYear ? FORMS.monthYear : FORMS.month);
	if (kind === "day") return write.text(parts, newMonth ? FORMS.monthDay : FORMS.day);
	return write.text(parts, parts.hour === 0 ? FORMS.monthDay : FORMS.hour);
}

const TITLES: Record<Exclude<Grain, "week" | "quarter">, Intl.DateTimeFormatOptions> = {
	hour: { month: "short", day: "numeric", hour: "numeric" },
	day: { weekday: "short", month: "short", day: "numeric", year: "numeric" },
	month: { month: "long", year: "numeric" },
	year: { year: "numeric" },
};

/**
 * A bucket's whole name, for a tooltip: "Tue, Nov 3, 2026", "Nov 2 – 8, 2026" for a week,
 * "Oct – Dec 2026" for a quarter.
 */
function bucketTitle(
	bucket: Bucket,
	at: { parts: Parts; grain: Grain },
	write: DateWriter,
): string {
	const { parts, grain } = at;
	if (grain !== "week" && grain !== "quarter") return write.text(parts, TITLES[grain]);
	// A week's last day is six days on; a quarter's last month, two months on.
	const end =
		grain === "week"
			? new Date(asDate(parts).getTime() + 6 * DAY)
			: asDate({ ...parts, month: parts.month + 2, day: 1 });
	const options = grain === "week" ? FORMS.week : FORMS.monthYear;
	return bucket.to > bucket.from ? write.range(parts, end, options) : write.text(parts, options);
}

/** Each axis's buckets' names, by locale: written once, however often the chart is drawn again (a resize). */
const TITLED = new WeakMap<TimeX, Map<string, readonly string[]>>();

/**
 * Every bucket's whole name, for a tooltip and a summary: the host's own for it when it gave
 * one, else the calendar's, read from the bucket's label when that is a date and from its first
 * instant when it is not. Written once an axis and a locale: an axis is read as it was given.
 */
export function bucketTitles(x: TimeX, locale?: string): readonly string[] {
	const known = TITLED.get(x) ?? new Map<string, readonly string[]>();
	TITLED.set(x, known);
	const kept = known.get(locale ?? "");
	if (kept !== undefined) return kept;
	const titles = titlesOf(x, locale);
	known.set(locale ?? "", titles);
	return titles;
}

/** Every bucket's whole name, written. */
function titlesOf(x: TimeX, locale: string | undefined): string[] {
	const parts = partsOf(x);
	const write = dateWriter(locale);
	return x.buckets.map((bucket, i) => {
		const given = said(x.titles?.[i]);
		if (given !== undefined) return given;
		const own = parts[i];
		// Every bucket has its parts; the label stands in only to keep this total.
		return own === undefined
			? bucket.label
			: bucketTitle(bucket, { parts: own, grain: x.grain }, write);
	});
}
