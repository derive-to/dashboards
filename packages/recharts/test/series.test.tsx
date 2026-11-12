import type { TileAnswer } from "@derive-dashboards/core";
import { describe, expect, it } from "vitest";
import { toSeries } from "../src/index";

const base = { widgetId: "w", coverage: { applied: [], dropped: [] }, consistency: "snapshot" };

describe("toSeries", () => {
	it("makes one series per value column over the bucket axis, with readable labels", () => {
		const answer: TileAnswer = {
			...base,
			columns: [
				{ as: "t", label: "Month", type: "time", grain: "month" },
				{ as: "m1", label: "Revenue", type: "decimal", unit: "USD" },
			],
			rows: [
				["2026-06-01", { t: "decimal", v: "31795.00" }],
				["2026-07-01", { t: "decimal", v: "29353.00" }],
			],
		};
		expect(toSeries(answer, "en-US")).toMatchObject({
			points: [
				{ x: "Jun 2026", m1: 31_795 },
				{ x: "Jul 2026", m1: 29_353 },
			],
			series: [{ key: "m1", label: "Revenue" }],
		});
	});

	it("splits the first value by a second key column, one series per value", () => {
		const answer: TileAnswer = {
			...base,
			columns: [
				{ as: "t", label: "Day", type: "time", grain: "day" },
				{ as: "d1", label: "Status", type: "string" },
				{ as: "m1", label: "Tasks", type: "int" },
			],
			rows: [
				["2026-11-01", "open", { t: "int", v: "2" }],
				["2026-11-01", "done", { t: "int", v: "5" }],
				["2026-11-02", "open", { t: "int", v: "1" }],
			],
		};
		const { points, series } = toSeries(answer, "en-US");
		expect(series.map((s) => s.label)).toEqual(["open", "done"]);
		expect(points).toEqual([
			{ x: "Nov 1", 's"open"': 2, 's"done"': 5 },
			{ x: "Nov 2", 's"open"': 1 },
		]);
	});
});
