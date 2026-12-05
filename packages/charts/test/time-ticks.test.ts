import { describe, expect, it } from "vitest";
import type { TimeX } from "../src/data/types";
import { timeTicks } from "../src/scale/time-ticks";
import { tableMeasure } from "../src/text/measure";

// A count by hour over a month leaves out the hours with no data: most days have no bucket at
// midnight. Its axis still names its days or weeks, never its first and last hour alone.

const HOUR = 3_600_000;
const START = Date.UTC(2026, 7, 3);

/** Every fifth hour of the 31 days from Aug 3, as UTC instants, the midnights left out. */
const sparse: TimeX = {
	grain: "hour",
	zone: "UTC",
	buckets: Array.from({ length: 31 * 24 }, (_, i) => START + i * HOUR)
		.filter((at, i) => i % 5 === 1 && new Date(at).getUTCHours() !== 0)
		.map((at) => ({ label: new Date(at).toISOString(), from: at, to: at + HOUR })),
};

const ticksAt = (width: number) =>
	timeTicks(sparse, {
		center: (i) => (i / sparse.buckets.length) * width,
		min: 0,
		max: width,
		measure: tableMeasure,
		locale: "en-US",
	}).map((tick) => tick.text);

describe("an axis of sparse hours over a month", () => {
	it("names its days where it has the room, never only hours", () => {
		const ticks = ticksAt(600);
		expect(ticks.length).toBeGreaterThan(2);
		expect(ticks.some((text) => /AM|PM/u.test(text))).toBe(false);
	});

	it("names its ends by date where it has room for two only", () => {
		const ticks = ticksAt(140);
		expect(ticks.every((text) => !/AM|PM/u.test(text))).toBe(true);
	});
});
