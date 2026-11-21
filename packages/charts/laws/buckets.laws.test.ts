import { formatTextTime, parseTextTime } from "@derive-to/dashboards-core";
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
import { wallInstants } from "../src/scale/calendar";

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

const ZONES = ["America/Santiago", "America/Havana", "Australia/Lord_Howe", "America/New_York"];
const YEAR = { from: 1_767_225_600_000_000n, to: 1_798_761_600_000_000n };
const MINUTE = 60_000;

/** Wall time held as if it were UTC, as `YYYY-MM-DD HH:MM:00`. */
const wallText = (wall: number) => new Date(wall).toISOString().slice(0, 16).replace("T", " ");

describe.each(ZONES)("in %s", (zone) => {
	it("each day of 2026 starts when core starts it", () => {
		const { buckets } = timeBuckets("2026-01-01", { grain: "day", count: 365, timezone: zone });
		for (const bucket of buckets) {
			const date = parseDate(bucket.label);
			if (date === undefined) throw new Error(bucket.label);
			expect([bucket.label, bucket.from]).toEqual([
				bucket.label,
				Number(startOfDate(date, zone) / 1000n),
			]);
		}
	});

	it("a wall time a clock change repeats is its first, one it skips is moved on by the gap", () => {
		const inZone = wallInstants(zone);
		const segments = offsetSegments(YEAR, zone);
		expect(segments.length).toBeGreaterThan(1);
		for (const [i, change] of segments.slice(1).entries()) {
			const at = Number(change.from / 1000n);
			const offsets = [segments[i]?.offsetMinutes ?? 0, change.offsetMinutes];
			const low = at + (Math.min(...offsets) - 180) * MINUTE;
			const high = at + (Math.max(...offsets) + 180) * MINUTE;
			for (let wall = low; wall <= high; wall += 15 * MINUTE) {
				const naive = parseNaiveTime(`${wallText(wall)}:00`);
				if (naive === undefined) throw new Error(wallText(wall));
				const rule = { zone, ambiguous: "earlier", nonexistent: "shift_forward" } as const;
				const want = Number((resolveNaive(naive, rule) ?? 0n) / 1000n);
				expect([wallText(wall), inZone(wall)]).toEqual([wallText(wall), want]);
			}
		}
	});
});
