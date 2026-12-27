import type { TileAnswer } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { ENGLISH, tapOpens, toSeries, valueChange, wholeValues } from "../src/index";

// The React kit's chart rules, which every chart kit reads: how an answer becomes series to draw
// (`toSeries`), and when a tap opens a mark (`tapOpens`). Recharts re-exports both; they are
// proven here, with their owner.

type Rows = Pick<TileAnswer, "columns" | "rows">;

/** Points without their place (`#`), to compare what is drawn. */
const plain = (points: readonly Record<string, unknown>[]) =>
	points.map(({ "#": _place, ...rest }) => rest);

const usd = { id: "m1", role: "measure", label: "Amount", type: "decimal", unit: "USD" } as const;
const count = { id: "m2", role: "measure", label: "Orders", type: "int" } as const;
const share = {
	id: "m3",
	role: "measure",
	label: "Paid",
	type: "decimal",
	format: "percent",
} as const;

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

	it("reads keys and values by their role, in any column order", () => {
		const answer: Rows = {
			columns: [usd, { id: "d1", role: "dimension", label: "Region", type: "string" }],
			rows: [[{ t: "decimal", v: "10" }, "West"]],
		};
		const drawn = toSeries(answer, { locale: "en-US" });
		expect(drawn.points).toEqual([{ x: "West", "#": 0, m1: 10 }]);
		expect(drawn.series.map((s) => s.column.id)).toEqual(["m1"]);
	});

	it("puts a second unit on the right axis and names a third as not drawn", () => {
		const answer: Rows = {
			columns: [{ id: "d1", role: "dimension", label: "Month", type: "string" }, usd, count, share],
			rows: [["Oct", { t: "decimal", v: "10" }, 3, { t: "decimal", v: "50" }]],
		};
		const drawn = toSeries(answer, { locale: "en-US" });
		expect(drawn.series.map((s) => [s.key, s.axis])).toEqual([
			["m1", "left"],
			["m2", "right"],
		]);
		expect(drawn.notDrawn.map((c) => c.label)).toEqual(["Paid"]);
	});

	it("names the values a split cannot draw instead of dropping them", () => {
		const answer: Rows = {
			columns: [
				{ id: "d1", role: "dimension", label: "Region", type: "string" },
				{ id: "d2", role: "dimension", label: "Status", type: "string" },
				usd,
				count,
			],
			rows: [["West", "done", { t: "decimal", v: "10" }, 20]],
		};
		const drawn = toSeries(answer, { locale: "en-US" });
		expect(drawn.series.map((s) => s.column.id)).toEqual(["m1"]);
		expect(drawn.notDrawn.map((c) => c.label)).toEqual(["Orders"]);
	});

	it("maps a segment back to its row, Other included, and never to the total", () => {
		const answer: Rows = {
			columns: [
				{ id: "d1", role: "dimension", label: "Status", type: "string" },
				{ id: "d2", role: "dimension", label: "Priority", type: "string" },
				{ id: "m1", role: "measure", label: "Tasks", type: "int" },
			],
			rows: [
				["open", "high", 2],
				["open", { mark: "other" }, 1],
				["done", "high", 4],
				[{ mark: "all" }, { mark: "all" }, 7],
			],
		};
		const drawn = toSeries(answer);
		const open = drawn.points.findIndex((p) => p.x === "open");
		expect(drawn.rowAt(open, 's"high"')).toBe(0);
		expect(drawn.rowAt(open, "other")).toBe(1);
		expect(drawn.points.map((p) => p.x)).toEqual(["open", "done"]);
	});
});

/** Every tap the rule can be asked about: finger, moved, shown. */
const TAPS = [false, true].flatMap((finger) =>
	[false, true].flatMap((moved) => [false, true].map((shown) => ({ finger, moved, shown }))),
);

describe("the touch model", () => {
	it("opens on a mouse or a key at once, and on a finger only for the mark it showed, not dragged", () => {
		expect(TAPS.filter((t) => tapOpens(t))).toEqual([
			...TAPS.filter((t) => !t.finger),
			{ finger: true, moved: false, shown: true },
		]);
	});
});

describe("wholeValues", () => {
	const day = { id: "t", role: "time", label: "Day", type: "time", grain: "day" } as const;
	const platform = { id: "d1", role: "dimension", label: "Platform", type: "string" } as const;

	it("reads each split series' value from the whole, not from its buckets' sum", () => {
		const answer = {
			columns: [day, platform, count],
			rows: [
				["2026-12-26", "X", 5],
				["2026-12-26", "Email", 2],
				["2026-12-27", "X", 5],
			],
			whole: {
				rows: [
					["Email", 2],
					["X", 6],
					[{ mark: "all" as const }, 8],
				],
			},
		};
		const drawn = toSeries(answer);
		const values = wholeValues(answer, drawn);
		expect(drawn.series.map((s) => [s.label, values.get(s.key)])).toEqual([
			["X", 6],
			["Email", 2],
		]);
	});

	it("reads each measure's from the whole's one row, and nothing where there is no whole", () => {
		const answer = {
			columns: [day, usd, count],
			rows: [["2026-12-27", 1, 5]],
			whole: { rows: [[9, 40]] },
		};
		expect([...wholeValues(answer, toSeries(answer))]).toEqual([
			["m1", 9],
			["m2", 40],
		]);
		const { whole: _whole, ...bare } = answer;
		expect(wholeValues(bare, toSeries(bare)).size).toBe(0);
	});
});

describe("valueChange", () => {
	const props = { widget: { kind: "line" }, messages: ENGLISH, locale: "en-US" };
	const sizeOf = (now: number | null, was: number | null) =>
		valueChange(now, was, { column: count, props });

	it("says what a number tile says: a share, the amount from nothing, and no move for none", () => {
		expect(sizeOf(35, 38)).toMatchObject({ way: "down", size: "7.89%" });
		expect(sizeOf(26, 0)).toMatchObject({ way: "up", size: "26" });
		expect(sizeOf(8, 8)).toBeUndefined();
		expect(sizeOf(8, null)).toBeUndefined();
	});

	it("writes a chart's change to the places the chart's own display asks for", () => {
		const widget = { kind: "line", display: { changePlaces: 0 } };
		const moved = valueChange(35, 38, { column: count, props: { ...props, widget } });
		expect(moved?.size).toBe("8%");
	});
});
