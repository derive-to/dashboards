import type { TileAnswer } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { toSeries } from "../src/index";

type Rows = Pick<TileAnswer, "columns" | "rows">;

/** Points without their place (`#`), to compare what is drawn. */
const plain = (points: readonly Record<string, unknown>[]) =>
	points.map(({ "#": _place, ...rest }) => rest);

describe("toSeries", () => {
	it("makes one series per value column over the bucket axis, with readable labels", () => {
		const answer: Rows = {
			columns: [
				{ id: "t", role: "time" as const, label: "Month", type: "time", grain: "month" },
				{ id: "m1", role: "measure" as const, label: "Revenue", type: "decimal", unit: "USD" },
			],
			rows: [
				["2026-06-01", { t: "decimal", v: "31795.00" }],
				["2026-07-01", { t: "decimal", v: "29353.00" }],
			],
		};
		expect(toSeries(answer, { locale: "en-US" })).toMatchObject({
			points: [
				{ x: "Jun 2026", m1: 31_795 },
				{ x: "Jul 2026", m1: 29_353 },
			],
			series: [{ key: "m1", label: "Revenue" }],
		});
	});

	it("draws the calcs when there are any: a share is what the widget is for", () => {
		const answer: Rows = {
			columns: [
				{ id: "d1", role: "dimension" as const, label: "Status", type: "string" },
				{ id: "m1", role: "measure" as const, label: "Tasks", type: "int" },
				{
					id: "c1",
					role: "calc" as const,
					label: "Share of tasks",
					type: "decimal",
					format: "percent",
				},
			],
			rows: [["done", { t: "int", v: "272" }, { t: "decimal", v: "55.620000" }]],
		};
		const { points, series } = toSeries(answer, { locale: "en-US" });
		expect(series.map((x) => x.key)).toEqual(["c1"]);
		expect(plain(points)).toEqual([{ x: "done", c1: 55.62 }]);
	});

	it("splits the first value by a second key column, one series per value", () => {
		const answer: Rows = {
			columns: [
				{ id: "t", role: "time" as const, label: "Day", type: "time", grain: "day" },
				{ id: "d1", role: "dimension" as const, label: "Status", type: "string" },
				{ id: "m1", role: "measure" as const, label: "Tasks", type: "int" },
			],
			rows: [
				["2026-11-01", "open", { t: "int", v: "2" }],
				["2026-11-01", "done", { t: "int", v: "5" }],
				["2026-11-02", "open", { t: "int", v: "1" }],
			],
		};
		const { points, series } = toSeries(answer, { locale: "en-US" });
		expect(series.map((s) => s.label)).toEqual(["open", "done"]);
		expect(plain(points)).toEqual([
			{ x: "Nov 1", 's"open"': 2, 's"done"': 5 },
			{ x: "Nov 2", 's"open"': 1 },
		]);
	});

	it("draws a segment's left-out values as one more series, Other", () => {
		const answer = {
			columns: [
				{ id: "d1", role: "dimension" as const, label: "Assignee", type: "string" as const },
				{ id: "d2", role: "dimension" as const, label: "Priority", type: "string" as const },
				{ id: "m1", role: "measure" as const, label: "Tasks", type: "int" as const },
			],
			rows: [
				["Ada", "high", { t: "int" as const, v: "3" }],
				["Hal", "high", { t: "int" as const, v: "1" }],
				[null, "high", { t: "int" as const, v: "4" }],
				["Ada", { mark: "other" as const }, { t: "int" as const, v: "2" }],
				[{ mark: "other" as const }, { mark: "other" as const }, { t: "int" as const, v: "5" }],
				[{ mark: "all" as const }, { mark: "all" as const }, { t: "int" as const, v: "11" }],
			],
		};
		const { points, series } = toSeries(answer, { locale: "en-US" });
		expect(series.map((s) => s.label)).toEqual(["high", "Other"]);
		expect(plain(points)).toEqual([
			{ x: "Ada", 's"high"': 3, other: 2 },
			{ x: "Hal", 's"high"': 1 },
			{ x: "No assignee", 's"high"': 4 },
			{ x: "Other", other: 5 },
		]);
	});

	it("plots a split's calc, not the measure it reads", () => {
		const answer: Rows = {
			columns: [
				{ id: "d1", role: "dimension" as const, label: "Region", type: "string" },
				{ id: "d2", role: "dimension" as const, label: "Status", type: "string" },
				{ id: "m1", role: "measure" as const, label: "Tasks", type: "int" },
				{ id: "c1", role: "calc" as const, label: "Share", type: "decimal", format: "percent" },
			],
			rows: [["West", "done", { t: "int", v: "10" }, { t: "decimal", v: "25" }]],
		};
		const drawn = toSeries(answer, { locale: "en-US" });
		expect(drawn.series.map((s) => s.column.id)).toEqual(["c1"]);
		expect(plain(drawn.points)).toEqual([{ x: "West", 's"done"': 25 }]);
	});

	it("keeps points apart that read alike, and maps each back to its own row", () => {
		const answer: Rows = {
			columns: [
				{ id: "t", role: "time" as const, label: "Day", type: "time", grain: "day" },
				{ id: "d1", role: "dimension" as const, label: "Status", type: "string" },
				{ id: "m1", role: "measure" as const, label: "Tasks", type: "int" },
			],
			rows: [
				["2025-11-01", "done", 2],
				["2026-11-01", "done", 5],
			],
		};
		const drawn = toSeries(answer, { locale: "en-US" });
		expect(drawn.points.map((p) => p['s"done"'])).toEqual([2, 5]);
		expect([0, 1].map((i) => drawn.rowAt(i, 's"done"'))).toEqual([0, 1]);
	});

	it("splits by every further key, so a third grouping is a series, not overwritten", () => {
		const answer: Rows = {
			columns: [
				{ id: "d1", role: "dimension" as const, label: "Month", type: "string" },
				{ id: "d2", role: "dimension" as const, label: "Team", type: "string" },
				{ id: "d3", role: "dimension" as const, label: "Priority", type: "string" },
				{ id: "m1", role: "measure" as const, label: "Tasks", type: "int" },
			],
			rows: [
				["Oct", "design", "high", 3],
				["Oct", "design", "low", 4],
			],
		};
		const drawn = toSeries(answer, { locale: "en-US" });
		expect(drawn.series.map((s) => s.label)).toEqual(["design · high", "design · low"]);
		expect(plain(drawn.points)).toEqual([
			{ x: "Oct", 's["design","high"]': 3, 's["design","low"]': 4 },
		]);
	});
});
