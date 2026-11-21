import { formatTextTime, parseTextTime, wallClock } from "@derive-to/dashboards-core";
import {
	offsetSegments,
	parseDate,
	parseNaiveTime,
	resolveNaive,
	startOfDate,
} from "@derive-to/dashboards-core/conformance";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { measure, timeBuckets } from "../src/index";

// Charts reads a row's text by core's grammar and places wall time in a zone as core does,
// held here to core's own readers, which use the calendar library charts leaves out.

const pick = (...texts: string[]) => fc.constantFrom(...texts);

/** Text near and across the grammar's edges: day, clock, fraction and offset. */
const texts = fc
	.tuple(
		pick("2026", "2024", "1969", "0001"),
		pick("01", "02", "09", "12", "13", "00", "9"),
		pick("01", "28", "29", "30", "31", "32"),
		fc.option(
			fc.tuple(
				pick("T", "t", " ", "_"),
				pick("00", "23", "24"),
				pick("00", "59", "60"),
				pick("", ":00", ":59", ":60"),
				pick("", ".5", ".123456789", "."),
				pick("", "Z", "z", "+00", "+14", "+14:00", "+14:30", "+25:00", "-03:00", "+0530", "+15"),
			),
		),
	)
	.map(([y, m, d, time]) => `${y}-${m}-${d}${time?.join("") ?? ""}`);

/** Whether core reads a text: a text time, a naive time or a date. */
const coreReads = (text: string) =>
	parseTextTime(text) !== undefined ||
	parseNaiveTime(text) !== undefined ||
	parseDate(text) !== undefined;

/** One day bucket holding a row dated by `text`, in UTC. */
const oneDay = (day: string, text: string) =>
	timeBuckets(day, {
		grain: "day",
		count: 1,
		rows: [{ t: text, v: 1 }],
		at: "t",
		series: { v: measure("V") },
	});

describe("a row's text", () => {
	it("is read exactly when core reads it, in the day core places it", () => {
		fc.assert(
			fc.property(texts, (text) => {
				const instant = parseTextTime(text);
				const day =
					instant === undefined ? text.slice(0, 10) : formatTextTime(instant).slice(0, 10);
				const read = (() => {
					try {
						return oneDay(day, text).series[0]?.values[0] === 1;
					} catch {
						return false;
					}
				})();
				expect(read).toBe(coreReads(text));
			}),
			{ numRuns: 2000 },
		);
	});
});

/** A calendar date in any year core holds, as `YYYY-MM-DD`; days past a month's end are left out. */
const dates = fc
	.tuple(
		fc.integer({ min: 1, max: 9990 }),
		fc.integer({ min: 1, max: 12 }),
		pick("01", "15", "28", "29", "30", "31"),
	)
	.map(([y, m, d]) => `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${d}`)
	.filter((text) => parseDate(text) !== undefined);

const STEP = {
	day: { days: 1 },
	week: { weeks: 1 },
	month: { months: 1 },
	quarter: { months: 3 },
	year: { years: 1 },
} as const;

describe("a bucket's steps", () => {
	it("are the calendar's in every year from 1 to 9999, years 1 to 99 too", () => {
		const grains = fc.constantFrom("day", "week", "month", "quarter", "year" as const);
		const early = fc.constantFrom("0001-01-31", "0050-01-01", "0099-11-30");
		fc.assert(
			fc.property(fc.oneof(dates, early), grains, (from, grain) => {
				const start = parseDate(from);
				if (start === undefined) throw new Error(from);
				const unit = Object.entries(STEP[grain]);
				const want = [0, 1, 2].map((i) => {
					const date = start.add(Object.fromEntries(unit.map(([k, v]) => [k, v * i])));
					return [date.toString(), Number(startOfDate(date, "UTC") / 1000n)];
				});
				const { buckets } = timeBuckets(from, { grain, count: 3 });
				expect(buckets.map((b) => [b.label, b.from])).toEqual(want);
			}),
			{ numRuns: 1000 },
		);
	});
});

// Zones whose clock changes run back to local mean time, which has seconds: Africa/Monrovia was
// 44:30 behind until 1972, America/New_York 4:56:02 until 1883, Europe/Amsterdam 19:32 ahead.
const ZONES = [
	"America/Santiago",
	"America/Havana",
	"Australia/Lord_Howe",
	"America/New_York",
	"Africa/Monrovia",
	"Europe/Amsterdam",
];
/** From 1800 to 2040: every clock change, and the local mean time before the first. */
const YEARS = { from: -5_364_662_400_000_000n, to: 2_208_988_800_000_000n };
const MINUTE = 60_000;

/** Wall time held as if it were UTC, as `YYYY-MM-DD HH:MM:00`. */
const wallText = (wall: number) => new Date(wall).toISOString().slice(0, 16).replace("T", " ");

/** Each day bucket from a date, with when it starts and when core starts its day. */
function dayStarts(from: string, zone: string, count: number) {
	const { buckets } = timeBuckets(from, { grain: "day", count, timezone: zone });
	return buckets.map((bucket) => {
		const date = parseDate(bucket.label);
		if (date === undefined) throw new Error(bucket.label);
		return { day: bucket.label, from: bucket.from, core: Number(startOfDate(date, zone) / 1000n) };
	});
}

/** The days of `dayStarts` that start other than when core starts them. */
const offCore = (from: string, zone: string, count: number) =>
	dayStarts(from, zone, count).filter((d) => d.from !== d.core);

describe.each(ZONES)("in %s", (zone) => {
	const segments = offsetSegments(YEARS, zone);

	it("each day of 2026 starts when core starts it", () => {
		expect(offCore("2026-01-01", zone, 365)).toEqual([]);
	});

	it("each day around a clock change since 1800, and of any year from 1 to 9999, starts when core starts it", () => {
		const changes = segments.map((s) => wallText(Number(s.from / 1000n) - 1440 * MINUTE));
		const anyYear = fc.sample(dates, { numRuns: 100, seed: 7 });
		const froms = [...changes.map((text) => text.slice(0, 10)), ...anyYear];
		expect(froms.flatMap((from) => offCore(from, zone, 3))).toEqual([]);
	});

	it("a wall time a clock change repeats is its first, one it skips is moved on by the gap", () => {
		const inZone = wallClock(zone);
		expect(segments.length).toBeGreaterThan(1);
		for (const [i, change] of segments.slice(1).entries()) {
			const at = Number(change.from / 1000n);
			const offsets = [segments[i]?.offsetMinutes ?? 0, change.offsetMinutes];
			const low = Math.floor(at / MINUTE + Math.min(...offsets) - 180) * MINUTE;
			const high = at + (Math.max(...offsets) + 180) * MINUTE;
			for (let wall = low; wall <= high; wall += 15 * MINUTE) {
				const naive = parseNaiveTime(`${wallText(wall)}:00`);
				if (naive === undefined) throw new Error(wallText(wall));
				const rule = { zone, ambiguous: "earlier", nonexistent: "shift_forward" } as const;
				const want = Number((resolveNaive(naive, rule) ?? 0n) / 1000n);
				expect([wallText(wall), inZone.instant(wall)]).toEqual([wallText(wall), want]);
			}
		}
	});
});
