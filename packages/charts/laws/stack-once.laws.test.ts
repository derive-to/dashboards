import { describe, expect, it, vi } from "vitest";
import {
	areaChart,
	columnChart,
	measure,
	type TimeTable,
	tableMeasure,
	timeBuckets,
} from "../src/index";
import * as stack from "../src/layout/stack";

// Law: a stacked chart stacks its series once. The axis that frames the stack and the marks
// drawn in that frame read the same stack (`layout/stack.ts`), however many buckets and series
// there are: stacking twice is work done twice, and a second stack could disagree with the
// first. A column chart with more buckets than pixels tries its buckets in wider columns until
// they fit (`columns-layout.ts`), and each way it tries is stacked once: no two stacks it makes
// are of the same columns. Counted, not timed, so no load can blur it.

vi.mock("../src/layout/stack", async (original) => {
	const real = await original<typeof stack>();
	return { ...real, stackOf: vi.fn<typeof real.stackOf>(real.stackOf) };
});

const visits = measure("Visits", { additive: true });
const env = { width: 640, height: 320, measure: tableMeasure };

/** Some series of `count` days, each rising. */
const days = (series: number, count: number): TimeTable => ({
	x: timeBuckets("2024-01-01", { grain: "day", count }),
	series: Array.from({ length: series }, (_s, s) => ({
		key: `s${String(s)}`,
		label: `Series ${String(s)}`,
		measure: visits,
		values: Array.from({ length: count }, (_v, i) => 10 + s + (i % 7)),
	})),
});

const STACKED = {
	area: (t: TimeTable) => areaChart(t, {}, env),
	"area as shares": (t: TimeTable) => areaChart(t, { arrange: "share" }, env),
	column: (t: TimeTable) => columnChart(t, {}, env),
	"column as shares": (t: TimeTable) => columnChart(t, { arrange: "share" }, env),
};

describe("law: a stacked chart stacks its series once", () => {
	it.each(Object.entries(STACKED))("%s", (_name, draw) => {
		const counted = vi.mocked(stack.stackOf);
		for (const [series, count] of [
			[3, 12],
			[6, 365],
			[12, 4000],
		] as const) {
			counted.mockClear();
			draw(days(series, count));
			const columns = counted.mock.calls.map(([, places]) => places);
			expect(columns.length).toBeGreaterThanOrEqual(1);
			expect(new Set(columns).size).toBe(columns.length);
			// A chart that draws a column a bucket, or a band, stacks once.
			expect(columns.length === 1 || count >= env.width / 2).toBe(true);
		}
	});
});
