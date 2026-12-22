import { said } from "../data/format";
import { type KeptGiven, onceGiven } from "../data/remember";
import type { Bucket, Grain, TimeX } from "../data/types";

// What a bucket's name says of the calendar. A day or longer bucket is named by the local date
// it starts on, so its parts are read from the name and no zone is needed; an hour bucket is an
// instant, read in the zone the chart was given.

/** A bucket's start on the calendar. `weekday` is 0 for Sunday. */
export type Parts = {
	year: number;
	month: number;
	day: number;
	hour: number;
	minute?: number;
	offsetName?: string;
	weekday: number;
};

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/u;

const DAY = 86_400_000;

const CALENDARS: KeptGiven<TimeX, Parts[]> = new WeakMap();

/** Share zoned calendar work across ticks, stop names and resizes. */
export function partsOf(x: TimeX): Parts[] {
	return onceGiven(CALENDARS, x, [], () => readCalendar(x));
}

function readCalendar(x: TimeX): Parts[] {
	let zoned: ReturnType<typeof zonedParts> | undefined;
	const parts = x.buckets.map((bucket) => {
		const date = dateParts(bucket.label);
		if (date !== undefined) return date;
		zoned ??= zonedParts(x.zone);
		return zoned(bucket.from);
	});
	return x.grain === "minute" && x.zone !== undefined && x.zone !== "UTC"
		? distinguishMinutes(parts, x)
		: parts;
}

// A clock can name two different instants 1:30. Only those minutes need the UTC
// offset in their tick and default tooltip. Keep the candidate labels measurable.
function distinguishMinutes(parts: Parts[], x: TimeX): Parts[] {
	const seen = new Set<number>();
	const repeated = new Set<number>();
	const wall = parts.map((p) => asDate(p).getTime());
	for (const time of wall) {
		if (seen.has(time)) repeated.add(time);
		seen.add(time);
	}
	if (repeated.size === 0) return parts;
	const fmt = new Intl.DateTimeFormat("en-US", { timeZone: x.zone, timeZoneName: "shortOffset" });
	return parts.map((p, i) => {
		const bucket = x.buckets[i];
		if (bucket === undefined || !repeated.has(asDate(p).getTime())) return p;
		const name = fmt.formatToParts(bucket.from).find((t) => t.type === "timeZoneName");
		return name === undefined ? p : { ...p, offsetName: name.value };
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
		minute: "numeric",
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
			minute: number("minute"),
			weekday: days.indexOf(parts.get("weekday") ?? "Sun"),
		};
	};
}

/** The parts as a date Intl can format: the wall time, held as if it were UTC. */
function asDate(p: Omit<Parts, "weekday">): Date {
	const date = new Date(0);
	date.setUTCFullYear(p.year, p.month - 1, p.day);
	date.setUTCHours(p.hour, p.minute ?? 0);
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
		text: (parts, options) => {
			const text = formatOf(options).format(asDate(parts));
			return parts.offsetName !== undefined && options.hour !== undefined
				? `${text} ${parts.offsetName}`
				: text;
		},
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
	minute: { hour: "numeric", minute: "2-digit" },
	hour: { hour: "numeric" },
	week: { month: "short", day: "numeric", year: "numeric" },
} as const satisfies Record<string, Intl.DateTimeFormatOptions>;

/** How fine a tick's label is: an hour, a day, a month or a year. */
export type TickKind = "minute" | "hour" | "day" | "month" | "year";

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
	if (kind === "minute") return write.text(parts, FORMS.minute);
	if (kind === "year") return write.text(parts, FORMS.year);
	if (kind === "month") return write.text(parts, newYear ? FORMS.monthYear : FORMS.month);
	if (kind === "day") return write.text(parts, newMonth ? FORMS.monthDay : FORMS.day);
	return write.text(parts, parts.hour === 0 ? FORMS.monthDay : FORMS.hour);
}

const TITLES: Record<Exclude<Grain, "week" | "quarter">, Intl.DateTimeFormatOptions> = {
	minute: { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" },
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

/**
 * Each axis's buckets' names, by locale: written once, however often the chart is drawn again (a
 * resize), and again when the axis was changed in place (`onceGiven`).
 */
const TITLED: KeptGiven<TimeX, Map<string, readonly string[]>> = new WeakMap();

/**
 * Every bucket's whole name, for a tooltip and a summary: the host's own for it when it gave
 * one, else the calendar's, read from the bucket's label when that is a date and from its first
 * instant when it is not. Written once an axis and a locale.
 */
export function bucketTitles(x: TimeX, locale?: string): readonly string[] {
	const known = onceGiven(TITLED, x, [], () => new Map<string, readonly string[]>());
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
