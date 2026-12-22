import { describe, expect, it } from "vitest";
import { columnChart, renderSvg, timeBuckets } from "../src/index";
import { partsOf } from "../src/scale/calendar";
import { env, of, overlappingTexts, sized, stopsOf, table } from "./helpers";

describe("selectable minute history", () => {
	it("keeps clock changes, midnight, nulls and observed zeros distinct", () => {
		const x = timeBuckets("2026-11-01T05:59:00Z", {
			grain: "minute",
			count: 3,
			timezone: "America/New_York",
			running: true,
		});
		const chart = columnChart({ ...table([[2, null, 0]]), x }, { arrange: "grouped" }, env);
		const stops = stopsOf(chart);
		expect(stops.map((s) => s.key)).toEqual(x.buckets.map((b) => b.label));
		expect(stops.map((s) => s.title)).toMatchObject([
			expect.stringContaining("1:59"),
			expect.stringContaining("1:00"),
			expect.stringContaining("1:01"),
		]);
		expect(stops.map((s) => s.items.length)).toEqual([1, 0, 1]);
		expect(stops.at(-1)?.note).toContain("so far");
	});
	it("refuses a start partway through a minute", () => {
		expect(() => timeBuckets("2026-03-09T23:59:01Z", { grain: "minute", count: 1 })).toThrow(
			/minute/u,
		);
	});
});
describe("column treatment", () => {
	it.each(["stacked", "grouped"] as const)(
		"stripes only incomplete buckets for %s bars",
		(arrange) => {
			const scene = columnChart(
				table([[10, 20, 30]], { running: true, late: true }),
				{ arrange, partial: "striped", partialColor: "--dd-series-2" },
				env,
			);
			const bars = of(scene, "bar", "rect");
			expect(bars.map((b) => b.fill)).toEqual([
				{ stripe: "--dd-series-2" },
				"--dd-series-1",
				{ stripe: "--dd-series-2" },
			]);
			const svg = renderSvg(scene, { id: "history" });
			expect(svg.match(/<pattern /gu)).toHaveLength(1);
			expect(svg).toContain("var(--dd-series-2)");
		},
	);
	it("retains the series colour distinction", () => {
		expect(() => columnChart(table([[1], [2]]), { partialColor: "teal" }, env)).toThrow(/series/u);
	});
	it("only names observed values and respects the host's exact text", () => {
		const data = table([[100, 0, null, 700]]);
		const series = data.series.map((s) => ({ ...s, texts: ["100", "0", undefined, "700"] }));
		const scene = columnChart({ ...data, series }, { valueLabels: "auto" }, env);
		expect(of(scene, "value", "text").map((t) => t.text)).toEqual(["100", "0", "700"]);
		expect(overlappingTexts(scene, env.measure)).toEqual([]);
		expect(of(columnChart(data, {}, env), "value", "text")).toHaveLength(0);
	});
	it("drops all labels together when they no longer fit", () => {
		const data = table([[10123, 20123, 30123, 40123, 50123, 60123, 70123]]);
		expect(
			of(columnChart(data, { valueLabels: "auto" }, sized(240, 175)), "value", "text"),
		).toHaveLength(0);
	});
});

it("distinguishes both occurrences of 1:30 on the axis and in stop names", () => {
	const x = timeBuckets("2026-11-01T05:30:00Z", {
		grain: "minute",
		count: 61,
		timezone: "America/New_York",
	});
	const scene = columnChart(
		{ ...table([Array.from({ length: 61 }, () => 1)]), x },
		{},
		sized(640, 320),
	);
	const stops = stopsOf(scene);
	expect(stops[0]?.title).not.toBe(stops.at(-1)?.title);
	const ticks = of(scene, "tick", "text")
		.map((t) => t.text)
		.filter((t) => t.includes(":"));
	expect(ticks.length).toBeGreaterThan(1);
	expect(new Set(ticks).size).toBe(ticks.length);
});
it("rejects a nonzero fraction even below millisecond precision", () => {
	expect(() => timeBuckets("2026-11-01T05:30:00.000001Z", { grain: "minute", count: 1 })).toThrow(
		/minute/u,
	);
});
it.each(["grouped", "stacked"] as const)(
	"preserves stripes alongside the repeated series cue for %s",
	(arrange) => {
		const data = table(
			[
				[1, 2, 3],
				[2, 3, 4],
			],
			{ running: true },
		);
		const series = data.series.map((s) => ({ ...s, color: "teal", slot: 0 }));
		const scene = columnChart({ ...data, series }, { arrange, partial: "striped" }, env);
		const striped = of(scene, "bar", "rect").filter((b) => typeof b.fill === "object");
		expect(striped).toHaveLength(2);
		expect(striped.some((b) => b.dash !== undefined)).toBe(true);
	},
);
it.each([{ v: [1, -2, 3] }, { v: [-10, -20, -30] }])(
	"keeps labels clear of ticks for $v",
	({ v }) => {
		const scene = columnChart(table([v]), { valueLabels: "auto" }, sized(640, 320));
		expect(of(scene, "value", "text")).toHaveLength(3);
		expect(overlappingTexts(scene, env.measure)).toEqual([]);
	},
);

it("reuses the calendar on resize and invalidates after a zone change", () => {
	const x = {
		...timeBuckets("2026-11-01T05:30:00Z", {
			grain: "minute",
			count: 300,
			timezone: "America/New_York",
		}),
	};
	const before = partsOf(x);
	expect(partsOf(x)).toBe(before);
	x.zone = "UTC";
	expect(partsOf(x)[0]?.hour).toEqual(5);
});

it("measures short labels on a phone", () => {
	const scene = columnChart(
		table([[1, 2, 3, 4, 5, 6, 7, 8]]),
		{ valueLabels: "auto" },
		sized(375, 240),
	);
	expect(of(scene, "value", "text")).toHaveLength(8);
	expect(overlappingTexts(scene, env.measure)).toEqual([]);
});
it("matches the tooltip swatch to an incomplete column", () => {
	const data = table([[1, 2, 3]], { running: true });
	const scene = columnChart(data, { partial: "striped", partialColor: "--dd-series-2" }, env);
	const stops = stopsOf(scene);
	expect(stops[0]?.items[0]?.color).toBe("--dd-series-1");
	expect(stops[2]?.items[0]?.color).toBe("--dd-series-2");
});
it("keeps minute precision across midnight in a small tile", () => {
	const x = timeBuckets("2026-12-22T23:59:00Z", { grain: "minute", count: 3 });
	const scene = columnChart({ ...table([[1, 2, 3]]), x }, {}, sized(220, 240));
	const ticks = of(scene, "tick", "text").map((t) => t.text);
	expect(ticks).toContain("11:59 PM");
	expect(ticks).toContain("12:01 AM");
});

it.each([120, 140, 240])("returns unused value space to the plot at height %i", (height) => {
	const x = timeBuckets("2026-12-22T11:00:00Z", { grain: "minute", count: 12 });
	const data = { ...table([Array.from({ length: 12 }, () => 10000)]), x };
	const opts = { title: "Requests", subtitle: "Last hour", source: "From logs" };
	const size = sized(375, height);
	const plain = columnChart(data, opts, size);
	const auto = columnChart(data, { ...opts, valueLabels: "auto" }, size);
	expect(of(plain, "bar", "rect").length).toBeGreaterThan(0);
	expect(of(auto, "value", "text")).toHaveLength(0);
	expect(auto.plot).toEqual(plain.plot);
	expect(auto.nodes).toEqual(plain.nodes);
});
