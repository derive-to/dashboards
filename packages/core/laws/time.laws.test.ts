import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	addMonths,
	bucketLabel,
	civilFromDays,
	daysFromCivil,
	parseTextTime,
	resolveRange,
	shiftedStart,
	UTC_OFFSET,
	weekday,
} from "../src/index";

/**
 * The core does its own calendar arithmetic. JavaScript's Date is an independent reference
 * for the proleptic Gregorian calendar in UTC, so every law below compares against it.
 */
const MS_PER_DAY = 86_400_000;
const dayNumber = fc.integer({
	min: daysFromCivil({ year: 1, month: 1, day: 1 }),
	max: daysFromCivil({ year: 9999, month: 12, day: 31 }),
});

describe("civil dates", () => {
	it("match Date for every day from year 1 to 9999 tried", () => {
		fc.assert(
			fc.property(dayNumber, (days) => {
				const reference = new Date(days * MS_PER_DAY);
				const civil = civilFromDays(days);
				return (
					civil.year === reference.getUTCFullYear() &&
					civil.month === reference.getUTCMonth() + 1 &&
					civil.day === reference.getUTCDate() &&
					weekday(days) === reference.getUTCDay()
				);
			}),
			{ numRuns: 20_000 },
		);
	});

	it("round-trip on every day of a whole 400-year cycle", () => {
		const start = daysFromCivil({ year: 2000, month: 3, day: 1 });
		const broken = Array.from({ length: 146_097 }, (_, i) => start + i).find(
			(days) => daysFromCivil(civilFromDays(days)) !== days,
		);
		expect(broken).toBeUndefined();
	});

	it("add months by clamping to the end of a shorter month", () => {
		expect(addMonths({ year: 2024, month: 1, day: 31 }, 1)).toEqual({
			year: 2024,
			month: 2,
			day: 29,
		});
		expect(addMonths({ year: 2023, month: 3, day: 31 }, -1)).toEqual({
			year: 2023,
			month: 2,
			day: 28,
		});
		expect(addMonths({ year: 2024, month: 12, day: 15 }, 13)).toEqual({
			year: 2026,
			month: 1,
			day: 15,
		});
	});
});

describe("text time", () => {
	const instant = fc.integer({ min: -62_135_596_800_000, max: 253_402_300_799_999 });

	it("reads what Date writes, to the microsecond", () => {
		fc.assert(
			fc.property(instant, (ms) => parseTextTime(new Date(ms).toISOString()) === ms * 1000),
			{ numRuns: 10_000 },
		);
	});

	it("applies the offset", () => {
		expect(parseTextTime("2026-03-08T10:00:00+05:30")).toBe(parseTextTime("2026-03-08T04:30:00Z"));
		expect(parseTextTime("2026-03-08 10:00:00.5-08:00")).toBe(
			(parseTextTime("2026-03-08T18:00:00Z") ?? 0) + 500_000,
		);
	});

	it("refuses anything outside the grammar or out of range", () => {
		const bad = [
			"2026-02-29T00:00:00Z",
			"2026-13-01T00:00:00Z",
			"2026-01-01T24:00:00Z",
			"2026-01-01T00:00:60Z",
			"2026-01-01T00:00:00",
			"2026-01-01T00:00:00+15:00",
			"2026-01-01T00:00:00.1234567Z",
			"infinity",
			"2026-1-01T00:00:00Z",
		];
		expect(bad.filter((text) => parseTextTime(text) !== undefined)).toEqual([]);
	});
});

describe("buckets and ranges", () => {
	const calendar = { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 } as const;
	const clock = { calendar, offsetAt: UTC_OFFSET };
	const at = (text: string) => parseTextTime(text) ?? Number.NaN;
	const instant = fc.integer({ min: at("1990-01-01T00:00:00Z"), max: at("2060-01-01T00:00:00Z") });
	const grain = fc.constantFrom("hour", "day", "week", "month", "quarter", "year" as const);

	it("put an instant in a bucket that starts at or before it and ends after it", () => {
		fc.assert(
			fc.property(instant, grain, (t, g) => {
				const start = shiftedStart(t, g, 0, clock);
				const next = shiftedStart(t, g, 1, clock);
				return start <= t && t < next;
			}),
			{ numRuns: 5000 },
		);
	});

	it("give every instant in one bucket the same label, and the next bucket a later one", () => {
		fc.assert(
			fc.property(instant, grain, (t, g) => {
				const start = shiftedStart(t, g, 0, clock);
				const next = shiftedStart(t, g, 1, clock);
				const label = bucketLabel(t, g, calendar);
				return (
					bucketLabel(start, g, calendar) === label &&
					bucketLabel(next - 1, g, calendar) === label &&
					bucketLabel(next, g, calendar) > label
				);
			}),
			{ numRuns: 5000 },
		);
	});

	it("start weeks on the calendar's week start and quarters on its fiscal year", () => {
		expect(bucketLabel(at("2026-11-11T12:00:00Z"), "week", calendar)).toBe("2026-11-09");
		expect(bucketLabel(at("2026-11-11T12:00:00Z"), "week", { ...calendar, weekStart: 0 })).toBe(
			"2026-11-08",
		);
		expect(
			bucketLabel(at("2026-11-11T12:00:00Z"), "quarter", { ...calendar, fiscalYearStartMonth: 2 }),
		).toBe("2026-11-01");
		expect(
			bucketLabel(at("2026-01-15T12:00:00Z"), "year", { ...calendar, fiscalYearStartMonth: 4 }),
		).toBe("2025-04-01");
	});

	it("label in the calendar's zone", () => {
		const kolkata = () => 330;
		expect(bucketLabel(at("2026-03-01T20:00:00Z"), "day", calendar, kolkata)).toBe("2026-03-02");
		expect(bucketLabel(at("2026-03-01T20:00:00Z"), "hour", calendar, kolkata)).toBe(
			"2026-03-02T01:00",
		);
	});

	it("resolve last n units: complete ones, or ending now with the current one", () => {
		const now = at("2026-11-11T15:30:00Z");
		expect(resolveRange({ last: 7, unit: "day", includeCurrent: false }, now, calendar)).toEqual({
			from: at("2026-11-04T00:00:00Z"),
			to: at("2026-11-11T00:00:00Z"),
		});
		expect(resolveRange({ last: 3, unit: "month", includeCurrent: true }, now, calendar)).toEqual({
			from: at("2026-09-01T00:00:00Z"),
			to: now,
		});
	});

	it("never end a relative range before it starts", () => {
		fc.assert(
			fc.property(
				instant,
				grain,
				fc.integer({ min: 1, max: 30 }),
				fc.boolean(),
				(now, unit, last, includeCurrent) => {
					const span = resolveRange({ last, unit, includeCurrent }, now, calendar);
					return span !== undefined && span.from < span.to;
				},
			),
		);
	});
});
