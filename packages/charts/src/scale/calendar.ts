import type { Bucket, Grain, TimeX } from "../data/types";

// What a bucket's name says of the calendar. A day or longer bucket is named by the local date
// it starts on, so its parts are read from the name and no zone is needed; an hour bucket is an
// instant, read in the zone the chart was given.

/** A bucket's start on the calendar. `weekday` is 0 for Sunday. */
export type Parts = { year: number; month: number; day: number; hour: number; weekday: number };

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/u;

/** The calendar parts of each bucket, in the buckets' order. */
export function partsOf(x: TimeX): Parts[] {
	const zoned = zonedParts(x.zone);
	return x.buckets.map((bucket) => dateParts(bucket.label) ?? zoned(bucket.from));
}

function dateParts(label: string): Parts | undefined {
	const found = DATE.exec(label);
	if (found === null) return undefined;
	const [year, month, day] = [Number(found[1]), Number(found[2]), Number(found[3])];
	const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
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

/** The parts as a date Intl can format: the wall time, held as if it were UTC. */
const asDate = (p: Parts) => new Date(Date.UTC(p.year, p.month - 1, p.day, p.hour));

const text = (p: Parts, locale: string | undefined, options: Intl.DateTimeFormatOptions) =>
	new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" }).format(asDate(p));

/** How fine a tick's label is: an hour, a day, a month or a year. */
export type TickKind = "hour" | "day" | "month" | "year";

/**
 * A tick's label, as short as its neighbours allow: a day reads "4" after "Nov 3", a month
 * "Feb" after "Jan 2026". `before` is the tick before it, when there is one.
 */
export function tickText(
	kind: TickKind,
	at: { parts: Parts; before?: Parts | undefined },
	locale?: string,
): string {
	const { parts, before } = at;
	const newYear = before === undefined || before.year !== parts.year;
	const newMonth = newYear || before.month !== parts.month;
	if (kind === "year") return text(parts, locale, { year: "numeric" });
	if (kind === "month")
		return text(parts, locale, newYear ? { month: "short", year: "numeric" } : { month: "short" });
	if (kind === "day")
		return text(parts, locale, newMonth ? { month: "short", day: "numeric" } : { day: "numeric" });
	return parts.hour === 0
		? text(parts, locale, { month: "short", day: "numeric" })
		: text(parts, locale, { hour: "numeric" });
}

const DAY = 86_400_000;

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
export function bucketTitle(
	bucket: Bucket,
	at: { parts: Parts; grain: Grain },
	locale?: string,
): string {
	const { parts, grain } = at;
	if (grain !== "week" && grain !== "quarter") return text(parts, locale, TITLES[grain]);
	const start = asDate(parts);
	// A week's last day is six days on; a quarter's last month, two months on.
	const end =
		grain === "week"
			? new Date(start.getTime() + 6 * DAY)
			: new Date(Date.UTC(parts.year, parts.month + 1, 1));
	const options: Intl.DateTimeFormatOptions =
		grain === "week"
			? { month: "short", day: "numeric", year: "numeric" }
			: { month: "short", year: "numeric" };
	const range = new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" });
	return bucket.to > bucket.from ? range.formatRange(start, end) : range.format(start);
}
