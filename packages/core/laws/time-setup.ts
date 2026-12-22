import * as fc from "fast-check";
import { type Calendar, type Grain, type Micros, parseTextTime } from "../src/index";
import { zonedAt } from "../src/time/temporal";
import { INSTANTS } from "../src/time/text-time";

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

/** A text time's instant; a law's own text that does not read is a fault in the law. */
export function at(text: string): Micros {
	const micros = parseTextTime(text);
	if (micros === undefined) throw new TypeError(`"${text}" is not text time.`);
	return micros;
}
export const instant = fc.bigInt({
	min: at("1970-01-01T00:00:00Z"),
	max: at("2060-01-01T00:00:00Z"),
});
/** Any instant the library holds: years 1 to 9999. */
export const anyInstant = fc.bigInt({ min: INSTANTS.from, max: INSTANTS.to - 1n });
export const grain = fc.constantFrom<Grain>(
	"minute",
	"hour",
	"day",
	"week",
	"month",
	"quarter",
	"year",
);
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
export const offsetAt = (t: Micros, zone: string) => zonedAt(t, zone).offsetNanoseconds / 1000;
export const RUNS = { numRuns: 3000 };
