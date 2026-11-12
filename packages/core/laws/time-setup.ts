import * as fc from "fast-check";
import { type Calendar, type Grain, parseTextTime } from "../src/index";
import { zonedAt } from "../src/time/temporal";

/**
 * Zones chosen for the ways they break naive code: daylight saving at 2 AM (New York,
 * London), a change at midnight (Santiago), half-hour and 45-minute offsets (Kolkata,
 * Kathmandu, St John's), a 30-minute daylight saving shift (Lord Howe) and a skipped day
 * (Apia, 30 December 2011).
 */
export const ZONES = [
	"UTC",
	"America/New_York",
	"Europe/London",
	"America/Santiago",
	"Asia/Kolkata",
	"Asia/Kathmandu",
	"America/St_Johns",
	"Australia/Lord_Howe",
	"Pacific/Apia",
] as const;
export const WHOLE_HOUR_SHIFTS = ZONES.filter((z) => z !== "Australia/Lord_Howe");

export const at = (text: string) => parseTextTime(text) ?? Number.NaN;
export const instant = fc.integer({
	min: at("1970-01-01T00:00:00Z"),
	max: at("2060-01-01T00:00:00Z"),
});
export const grain = fc.constantFrom<Grain>("hour", "day", "week", "month", "quarter", "year");
export const calendarIn = (
	timezone: string,
	weekStart: 0 | 1 | 6 = 1,
	fiscalYearStartMonth = 1,
): Calendar => ({
	timezone,
	weekStart,
	fiscalYearStartMonth,
});
export const calendar = fc
	.tuple(
		fc.constantFrom(...ZONES),
		fc.constantFrom<0 | 1 | 6>(0, 1, 6),
		fc.integer({ min: 1, max: 12 }),
	)
	.map(([zone, week, fiscal]) => calendarIn(zone, week, fiscal));
export const offsetAt = (t: number, zone: string) => zonedAt(t, zone).offsetNanoseconds / 1000;
export const RUNS = { numRuns: 3000 };
