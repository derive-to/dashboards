import { describe, expect, it } from "vitest";
import { areaChart, columnChart, measure } from "../src/index";
import { of, sized, stopsOf, table } from "./helpers";

// Values near the largest a float holds are still values: a share of two of them is a half, and
// an average of the largest and the least is a number, not a picture with no heights.

const HUGE = 1e308;

/** 3,000 days, every third the least a float holds, the rest the largest. */
const EVERY_THIRD_LEAST = Array.from({ length: 3000 }, (_v, i) => (i % 3 === 1 ? -HUGE : HUGE));

describe("values near the largest a float holds", () => {
	it("are each half of their whole when they are two equal parts", () => {
		const scene = areaChart(
			table([
				[HUGE, HUGE, HUGE],
				[HUGE, HUGE, HUGE],
			]),
			{ arrange: "share" },
			sized(480, 280),
		);
		const written = stopsOf(scene).flatMap((stop) => stop.items.map((item) => item.value));
		expect([...new Set(written)]).toEqual(["50%"]);
	});

	it("average to a number where columns share one, the largest beside the least", () => {
		// 3,000 days in 640 pixels share columns of 8 days, each averaging a quarter or a half of
		// the largest, though the largest less the least is past what a float holds.
		const given = table([EVERY_THIRD_LEAST], { grain: "day" });
		const plain = {
			...given,
			series: given.series.map((s) => ({ ...s, measure: measure("Value") })),
		};
		const scene = columnChart(plain, {}, sized(640, 280));
		expect(scene.summary).toContain("Merged: each column is the average of 8 days.");
		const heights = of(scene, "bar", "rect").map((bar) => bar.height);
		expect(heights.length).toBeGreaterThan(0);
		expect(Math.min(...heights)).toBeGreaterThan(0);
		expect(Math.max(...heights)).toBeLessThan(Number.POSITIVE_INFINITY);
		const distinct = [...new Set(heights)].toSorted((a, b) => a - b);
		expect(distinct).toHaveLength(2);
		expect(distinct.map((h) => h / Math.min(...distinct))).toEqual([1, 2]);
	});
});
