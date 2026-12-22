import { describe, expect, it } from "vitest";
import { columnChart, renderSvg, timeBuckets } from "../src/index";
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
		const data = table([[1, 2, 3, 4, 5, 6, 7]]);
		expect(
			of(columnChart(data, { valueLabels: "auto" }, sized(240, 175)), "value", "text"),
		).toHaveLength(0);
	});
});
