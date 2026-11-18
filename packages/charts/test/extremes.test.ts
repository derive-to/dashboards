import { describe, expect, it } from "vitest";
import { areaChart } from "../src/index";
import { mergedSeries, mergeOf } from "../src/kinds/columns-data";
import { sized, stopsOf, table } from "./helpers";

// Values near the largest a float holds are still values: a share of two of them is a half, and
// an average of the largest and the least is a number, not a picture with no heights.

const HUGE = 1e308;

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
		// The largest, the least, the largest: their average is a third of the largest, though
		// the largest less the least is past what a float holds.
		const days = [HUGE, -HUGE, HUGE, HUGE, -HUGE, HUGE];
		const given = table([days], { grain: "day" });
		const merged = mergedSeries(given.series, mergeOf(given.x, 3), false).flatMap((s) => s.values);
		expect(merged.map((value) => Math.round((Number(value) / HUGE) * 1000))).toEqual([333, 333]);
	});
});
