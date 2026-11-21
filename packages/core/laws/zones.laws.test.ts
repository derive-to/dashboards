import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import * as conformance from "../src/conformance/index";
import * as core from "../src/index";
import { bucketLabel } from "../src/index";
import { bucketStart, nextBucketStart } from "../src/time/bucket";
import { MICROS_PER_HOUR, parseDate, parseNaiveTime } from "../src/time/instant";
import { Temporal, zonedAt } from "../src/time/temporal";
import { offsetSegments, resolveNaive, startOfDate } from "../src/time/zone";
import { at, calendarIn, instant, offsetAt, RUNS, ZONES } from "./time-setup";

const INTERNALS = [
	"parseDate",
	"parseNaiveTime",
	"offsetSegments",
	"resolveNaive",
	"startOfDate",
	"plainDecimal",
];

describe("the public entry", () => {
	it("keeps core's time readers and digit writer to core and its conformance kit", () => {
		expect(INTERNALS.filter((name) => name in core)).toEqual([]);
		expect(INTERNALS.slice(0, 5).filter((name) => !(name in conformance))).toEqual([]);
	});
});

describe("the hard days", () => {
	const ny = calendarIn("America/New_York");

	it("make the New York spring-forward day 23 hours with no 2 AM", () => {
		const start = bucketStart(at("2026-03-08T12:00:00Z"), "day", ny);
		expect(nextBucketStart(start, "day", ny) - start).toBe(23n * MICROS_PER_HOUR);
		expect(bucketLabel(at("2026-03-08T06:59:59Z"), "hour", ny)).toBe("2026-03-08T06:00:00.000000Z");
		expect(bucketLabel(at("2026-03-08T07:00:00Z"), "hour", ny)).toBe("2026-03-08T07:00:00.000000Z");
		expect(zonedAt(at("2026-03-08T07:00:00Z"), "America/New_York").hour).toBe(3);
	});

	it("make the New York fall-back day 25 hours with two 1 AM buckets", () => {
		const start = bucketStart(at("2026-11-01T12:00:00Z"), "day", ny);
		expect(nextBucketStart(start, "day", ny) - start).toBe(25n * MICROS_PER_HOUR);
		expect(bucketLabel(at("2026-11-01T05:30:00Z"), "hour", ny)).toBe("2026-11-01T05:00:00.000000Z");
		expect(bucketLabel(at("2026-11-01T06:30:00Z"), "hour", ny)).toBe("2026-11-01T06:00:00.000000Z");
	});

	it("start a day at its first real instant when midnight does not exist", () => {
		const santiago = calendarIn("America/Santiago");
		const start = bucketStart(at("2026-09-06T12:00:00Z"), "day", santiago);
		expect(zonedAt(start, "America/Santiago").toPlainTime().toString()).toBe("01:00:00");
	});

	it("give the day Samoa skipped no bucket", () => {
		const apia = calendarIn("Pacific/Apia");
		const before = bucketStart(at("2011-12-29T12:00:00Z"), "day", apia);
		expect(bucketLabel(before, "day", apia)).toBe("2011-12-29");
		expect(bucketLabel(nextBucketStart(before, "day", apia), "day", apia)).toBe("2011-12-31");
	});

	it("start hour buckets at :30 and :15 past in Kolkata and Kathmandu", () => {
		expect(bucketLabel(at("2026-03-01T20:00:00Z"), "hour", calendarIn("Asia/Kolkata"))).toBe(
			"2026-03-01T19:30:00.000000Z",
		);
		expect(bucketLabel(at("2026-03-01T20:00:00Z"), "hour", calendarIn("Asia/Kathmandu"))).toBe(
			"2026-03-01T19:15:00.000000Z",
		);
		expect(bucketLabel(at("2026-03-01T20:00:00Z"), "day", calendarIn("Asia/Kolkata"))).toBe(
			"2026-03-02",
		);
	});

	it("start weeks on the calendar's week start and quarters on its fiscal year", () => {
		const utc = calendarIn("UTC");
		expect(bucketLabel(at("2026-11-11T12:00:00Z"), "week", utc)).toBe("2026-11-09");
		expect(bucketLabel(at("2026-11-11T12:00:00Z"), "week", calendarIn("UTC", 0))).toBe(
			"2026-11-08",
		);
		expect(bucketLabel(at("2026-11-11T12:00:00Z"), "week", calendarIn("UTC", 6))).toBe(
			"2026-11-07",
		);
		expect(bucketLabel(at("2026-11-11T12:00:00Z"), "quarter", calendarIn("UTC", 1, 2))).toBe(
			"2026-11-01",
		);
		expect(bucketLabel(at("2026-01-15T12:00:00Z"), "year", calendarIn("UTC", 1, 4))).toBe(
			"2025-04-01",
		);
	});
});

describe("dates and naive timestamps", () => {
	const date = fc
		.integer({ min: 0, max: 40_000 })
		.map((days) => Temporal.PlainDate.from("1970-01-01").add({ days }));

	it("keep a date column's own date in every zone that has that date", () => {
		fc.assert(
			fc.property(date, fc.constantFrom(...ZONES), (d, zone) => {
				const start = startOfDate(d, zone);
				const exists = zonedAt(start, zone).toPlainDate().equals(d);
				return !exists || bucketLabel(start, "day", calendarIn(zone)) === d.toString();
			}),
			RUNS,
		);
	});

	it("resolve a wall-clock time back to its instant under one of the two rules", () => {
		fc.assert(
			fc.property(instant, fc.constantFrom(...ZONES), (t, zone) => {
				const wall = zonedAt(t, zone).toPlainDateTime();
				const rule = { zone, nonexistent: "exclude" } as const;
				const earlier = resolveNaive(wall, { ...rule, ambiguous: "earlier" });
				const later = resolveNaive(wall, { ...rule, ambiguous: "later" });
				return earlier === t || later === t;
			}),
			RUNS,
		);
	});

	it("follow the column's rule in New York's repeated and skipped hours", () => {
		const zone = "America/New_York";
		const repeated = parseNaiveTime("2026-11-01 01:30:00");
		const skipped = parseNaiveTime("2026-03-08 02:30:00");
		if (repeated === undefined || skipped === undefined) throw new Error("did not parse");
		const rule = (
			ambiguous: "earlier" | "later" | "exclude",
			nonexistent: "shift_forward" | "exclude",
		) => ({ zone, ambiguous, nonexistent }) as const;
		expect(resolveNaive(repeated, rule("earlier", "exclude"))).toBe(at("2026-11-01T05:30:00Z"));
		expect(resolveNaive(repeated, rule("later", "exclude"))).toBe(at("2026-11-01T06:30:00Z"));
		expect(resolveNaive(repeated, rule("exclude", "exclude"))).toBeNull();
		expect(resolveNaive(skipped, rule("earlier", "shift_forward"))).toBe(
			at("2026-03-08T07:30:00Z"),
		);
		expect(resolveNaive(skipped, rule("earlier", "exclude"))).toBeNull();
	});

	it("refuse dates and naive times that do not exist on any calendar", () => {
		expect(parseDate("2025-02-29")).toBeUndefined();
		expect(parseDate("2024-02-29")?.toString()).toBe("2024-02-29");
		expect(parseNaiveTime("2026-01-01 24:00:00")).toBeUndefined();
		expect(parseNaiveTime("2026-01-01T00:00:00Z")).toBeUndefined();
	});
});

describe("offset segments", () => {
	it("tile a span with each piece at the zone's real offset, split at every change", () => {
		fc.assert(
			fc.property(
				instant,
				fc.integer({ min: 1, max: 400 }),
				fc.constantFrom(...ZONES),
				(from, days, zone) => {
					const span = { from, to: from + BigInt(days) * 24n * MICROS_PER_HOUR };
					const segments = offsetSegments(span, zone);
					const tiled = segments.every(
						(s, i) => s.from === (segments[i - 1]?.to ?? span.from) && s.from < s.to,
					);
					const exact = segments.every(
						(s) =>
							offsetAt(s.from, zone) / 60_000_000 === s.offsetMinutes &&
							offsetAt(s.to - 1n, zone) / 60_000_000 === s.offsetMinutes,
					);
					return tiled && exact && segments.at(-1)?.to === span.to;
				},
			),
			{ numRuns: 500 },
		);
	});
});
