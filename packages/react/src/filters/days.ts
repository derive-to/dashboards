// Dates for the bar: plain days, ranges in words, and what a calendar pick sends.
import { type DateRange, isDateOnly } from "@derive-to/dashboards-core";
import { dateFormat, instantOf } from "../format-time";
import type { RelativeRange } from "./logic";

export { dateFormat } from "../format-time";

/** A local date as a plain day, "2026-10-01". */
export const isoDay = (d: Date) =>
	`${String(d.getFullYear())}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
/** A plain day ("2026-10-01") as a local date at noon, so no zone can move it. */
export const fromIsoDay = (s: string) => {
	const [y, m, d] = s.slice(0, 10).split("-").map(Number);
	return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1, 12);
};
export const addDays = (d: Date, n: number) =>
	new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 12);
export const sameDay = (a: Date, b: Date) => isoDay(a) === isoDay(b);
/** Monday is 0, Sunday 6. */
export const weekday = (d: Date) => (d.getDay() + 6) % 7;
export const monthStart = (d: Date, by = 0) => new Date(d.getFullYear(), d.getMonth() + by, 1, 12);
export const monthEnd = (d: Date) => new Date(d.getFullYear(), d.getMonth() + 1, 0, 12);

/** One whole unit in words: "This month" runs to now, "Last month" is the whole one before. */
const oneUnit = ({ unit, includeCurrent }: RelativeRange) =>
	unit === "day"
		? includeCurrent
			? "Today"
			: "Yesterday"
		: `${includeCurrent ? "This" : "Last"} ${unit}`;

/** A relative range in words. One rolling hour is "Last 1 hour": it reaches back past this one. */
export function relativeLabel(r: RelativeRange): string {
	if (r.last === 1 && (r.rolling !== true || r.unit === "day")) return oneUnit(r);
	const units = `${String(r.last)} ${r.unit}${r.last === 1 ? "" : "s"}`;
	return `${r.includeCurrent ? "Last" : "Previous"} ${units}`;
}

/** An explicit range of plain days, the excluded end shown as the last day included. */
export function explicitDays(r: Extract<DateRange, { from: string }>): { first: Date; last: Date } {
	return { first: fromIsoDay(r.from), last: addDays(fromIsoDay(r.to), -1) };
}
/** The days of a pick that a calendar can show: plain days only, else none. */
export function pickedDays(r: DateRange | undefined): { from: Date; to: Date } | undefined {
	if (r === undefined || !("from" in r) || !isDateOnly(r.from) || !isDateOnly(r.to))
		return undefined;
	const { first, last } = explicitDays(r);
	return { from: first, to: last };
}
export const daysLabel = (first: Date, last: Date, locale?: string) =>
	`${dateFormat(locale, { month: "short", day: "numeric" }).format(first)} – ${dateFormat(locale, { month: "short", day: "numeric", year: "numeric" }).format(last)}`;

/** A range in words. Plain days read as days; times with an offset are instants, in the viewer's clock. */
export function rangeLabel(r: DateRange, locale?: string): string {
	if (!("from" in r)) return relativeLabel(r);
	const days = pickedDays(r);
	if (days !== undefined) return daysLabel(days.from, days.to, locale);
	const instant = dateFormat(locale, { dateStyle: "medium", timeStyle: "short" });
	// Read as core reads text time: what it refuses (a 30 February) is shown as written.
	const write = (text: string) => {
		const at = instantOf(text);
		return at === undefined ? text : instant.format(at);
	};
	return `${write(r.from)} – ${write(r.to)}`;
}

/** Today as a plain day in a time zone (the viewer's when none), at noon so no zone moves it. */
export function todayIn(zone: string | undefined, now = new Date()): Date {
	try {
		return fromIsoDay(
			dateFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit" }, zone).format(now),
		);
	} catch {
		return fromIsoDay(isoDay(now));
	}
}

/** The days a calendar pick sends: plain days, the end excluded, read by the server in the dashboard's zone. */
export const daysPick = (first: Date, last: Date): DateRange => ({
	from: isoDay(first),
	to: isoDay(addDays(last, 1)),
});
