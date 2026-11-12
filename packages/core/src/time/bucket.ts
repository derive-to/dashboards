import type { Calendar, Grain } from "../query/types";
import { addMonths, type Civil, civilFromDays, daysFromCivil, weekday } from "./civil";
import { MICROS_PER_DAY, type Micros } from "./instant";

/** Minutes east of UTC at an instant. The runtime supplies it from its zone data. */
export type OffsetAt = (instant: Micros) => number;

export const UTC_OFFSET: OffsetAt = () => 0;

/** A calendar and the zone offsets it is read in. */
export type Clock = { calendar: Calendar; offsetAt: OffsetAt };

const MICROS_PER_MINUTE = 60_000_000;
const MICROS_PER_HOUR = 60 * MICROS_PER_MINUTE;

/** A local wall-clock time: a day number and microseconds into that day. */
export type Local = { days: number; micros: number };

export function toLocal(instant: Micros, offsetAt: OffsetAt): Local {
	const local = instant + offsetAt(instant) * MICROS_PER_MINUTE;
	const days = Math.floor(local / MICROS_PER_DAY);
	return { days, micros: local - days * MICROS_PER_DAY };
}

/** The instant of a local wall-clock time, using the offset in force at that time. */
export function fromLocal(local: Micros, offsetAt: OffsetAt): Micros {
	const guess = local - offsetAt(local) * MICROS_PER_MINUTE;
	return local - offsetAt(guess) * MICROS_PER_MINUTE;
}

/** Months since the start of the fiscal year, for quarter and year buckets. */
function fiscalStart(civil: Civil, grain: "quarter" | "year", startMonth: number): Civil {
	const sinceStart = (civil.month - startMonth + 12) % 12;
	const back = grain === "year" ? sinceStart : sinceStart % 3;
	return addMonths({ ...civil, day: 1 }, -back);
}

/** The local day a bucket of this grain starts on, or the same day for hour and day. */
function startDay(days: number, grain: Grain, calendar: Calendar): number {
	switch (grain) {
		case "hour":
		case "day":
			return days;
		case "week":
			return days - ((weekday(days) - calendar.weekStart + 7) % 7);
		case "month":
			return daysFromCivil({ ...civilFromDays(days), day: 1 });
		case "quarter":
		case "year":
			return daysFromCivil(fiscalStart(civilFromDays(days), grain, calendar.fiscalYearStartMonth));
	}
}

function dateText(days: number): string {
	const { year, month, day } = civilFromDays(days);
	const pad = (n: number, width: number) => String(n).padStart(width, "0");
	return `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`;
}

/**
 * The bucket an instant falls in, named by its local start: `2026-03-01` for a day, week,
 * month, quarter or year, `2026-03-01T14:00` for an hour. Every engine labels buckets this
 * way, so results compare as text.
 */
export function bucketLabel(
	instant: Micros,
	grain: Grain,
	calendar: Calendar,
	offsetAt: OffsetAt = UTC_OFFSET,
): string {
	const local = toLocal(instant, offsetAt);
	const date = dateText(startDay(local.days, grain, calendar));
	if (grain !== "hour") return date;
	const hour = String(Math.floor(local.micros / MICROS_PER_HOUR)).padStart(2, "0");
	return `${date}T${hour}:00`;
}

/** The local start, in local microseconds, of the bucket that is `shift` buckets away. */
export function shiftedStart(instant: Micros, grain: Grain, shift: number, clock: Clock): Micros {
	const { calendar, offsetAt } = clock;
	const local = toLocal(instant, offsetAt);
	const day = startDay(local.days, grain, calendar);
	if (grain === "hour") {
		const hourStart =
			day * MICROS_PER_DAY + Math.floor(local.micros / MICROS_PER_HOUR) * MICROS_PER_HOUR;
		return hourStart + shift * MICROS_PER_HOUR;
	}
	if (grain === "day" || grain === "week") {
		return (day + shift * (grain === "week" ? 7 : 1)) * MICROS_PER_DAY;
	}
	const months = shift * (grain === "month" ? 1 : grain === "quarter" ? 3 : 12);
	return daysFromCivil(addMonths(civilFromDays(day), months)) * MICROS_PER_DAY;
}
