import type { DrillCrumb, TileAnswer } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { rowNamed } from "../src/drill/named-mark";

// A drill opened from a link was clicked nowhere on this page, so its tile's mark is found by
// what the drill's first step is named: the one row of the tile with those values in those
// fields. These hold it to naming the right row or none: a wrong mark tells the reader the
// drill is of something it is not.

type Answer = Pick<TileAnswer, "columns" | "rows" | "time">;

const byStatus: Answer = {
	columns: [
		{ id: "d1", role: "dimension", label: "Status", type: "string" },
		{ id: "m1", role: "measure", label: "Tasks", type: "int" },
	],
	rows: [
		["open", { t: "int", v: "3" }],
		["done", { t: "int", v: "5" }],
		[null, { t: "int", v: "1" }],
		[{ mark: "other" }, { t: "int", v: "2" }],
		[{ mark: "all" }, { t: "int", v: "11" }],
	],
};

const MONTHS = ["2026-09-01", "2026-10-01", "2026-11-01"];
const startOf = (label: string) => `${label}T00:00:00Z`;
const byMonthAndPlan: Answer = {
	columns: [
		{ id: "d1", role: "time", label: "Month", type: "time", grain: "month" },
		{ id: "d2", role: "dimension", label: "Plan", type: "string" },
		{ id: "m1", role: "measure", label: "Revenue", type: "decimal" },
	],
	rows: MONTHS.flatMap((month) => [
		[month, "Core", 10],
		[month, "Plus", 20],
	]),
	time: {
		grain: "month",
		buckets: MONTHS.map((label, i) => ({
			label,
			from: startOf(label),
			to: startOf(MONTHS[i + 1] ?? "2026-12-01"),
		})),
	},
};

const group = (label: string, value: DrillCrumb["value"]): DrillCrumb => ({
	label,
	value,
	kind: "group",
});
const month = (label: string): DrillCrumb => ({
	label: "Month",
	value: `${label}T00:00:00.000Z`,
	kind: "time",
	grain: "month",
});
/** A step over two fields, as a server writes it: the fields as its parts. */
const both = (...parts: DrillCrumb[]): DrillCrumb => ({
	label: parts.map((part) => part.label).join(" · "),
	value: null,
	kind: "group",
	parts,
});

describe("the row a drill's first step names", () => {
	it("is the one row with the step's value in the step's field", () => {
		expect(rowNamed(byStatus, group("Status", "open"))).toBe(0);
		expect(rowNamed(byStatus, group("Status", "done"))).toBe(1);
	});

	it("is the row with no value of the field, for a step of no value", () => {
		expect(rowNamed(byStatus, group("Status", null))).toBe(2);
	});

	it("is a row by its period and its group, where the tile is grouped by both", () => {
		const step = both(month("2026-10-01"), group("Plan", "Plus"));
		expect(rowNamed(byMonthAndPlan, step)).toBe(3);
		// Each row of a small world is named by its own fields' values, and by no other row's.
		const named = MONTHS.flatMap((label) =>
			["Core", "Plus"].map((plan) =>
				rowNamed(byMonthAndPlan, both(month(label), group("Plan", plan))),
			),
		);
		expect(named).toEqual(byMonthAndPlan.rows.map((_row, place) => place));
	});

	it("is a period by when it starts, however the instant is written", () => {
		const months: Answer = { ...byMonthAndPlan, rows: MONTHS.map((label) => [label, "Core", 1]) };
		const columns = months.columns.filter((column) => column.id !== "d2");
		const one: Answer = { ...months, columns, rows: MONTHS.map((label) => [label, 1]) };
		expect(rowNamed(one, month("2026-11-01"))).toBe(2);
		expect(rowNamed(one, { ...month("2026-11-01"), value: "2026-11-01T00:00:00+00:00" })).toBe(2);
	});

	it("is none where no row has the value, or the field is not the tile's", () => {
		expect(rowNamed(byStatus, group("Status", "blocked"))).toBeUndefined();
		expect(rowNamed(byStatus, group("Priority", "open"))).toBeUndefined();
		expect(rowNamed(byStatus)).toBeUndefined();
	});

	it("is none where two rows are alike: no mark is better than the wrong one", () => {
		const twice: Answer = { ...byStatus, rows: [...byStatus.rows, ["open", { t: "int", v: "9" }]] };
		expect(rowNamed(twice, group("Status", "open"))).toBeUndefined();
	});

	it("is none for a step that names less or more than the row's own fields", () => {
		expect(rowNamed(byMonthAndPlan, group("Plan", "Plus"))).toBeUndefined();
		expect(rowNamed(byMonthAndPlan, month("2026-10-01"))).toBeUndefined();
		expect(
			rowNamed(byStatus, both(group("Status", "open"), group("Plan", "Plus"))),
		).toBeUndefined();
	});

	it("is none for a step that is not a value: Other, a search, the whole tile, the period before", () => {
		const other: DrillCrumb = { label: "Status", value: null, kind: "other" };
		const search: DrillCrumb = { label: "Status", value: "open", kind: "search" };
		const total: DrillCrumb = { label: "", value: null, kind: "total" };
		const before: DrillCrumb = { ...group("Status", "open"), previous: true };
		expect([other, search, total, before].map((step) => rowNamed(byStatus, step))).toEqual([
			undefined,
			undefined,
			undefined,
			undefined,
		]);
	});

	it("never names a total's row or Other's, whatever the step", () => {
		const steps = [
			group("Status", "all"),
			group("Status", "other"),
			group("Status", "[object Object]"),
		];
		expect(steps.map((step) => rowNamed(byStatus, step))).toEqual([
			undefined,
			undefined,
			undefined,
		]);
	});

	it("names the row of a value the tile shows by its name, and none where two share it", () => {
		const byOwner: Answer = {
			columns: [
				{
					id: "d1",
					role: "dimension",
					label: "Owner",
					type: "string",
					labels: { u1: "Ada", u2: "Grace", u3: "Grace" },
				},
				{ id: "m1", role: "measure", label: "Tasks", type: "int" },
			],
			rows: [
				["u1", { t: "int", v: "3" }],
				["u2", { t: "int", v: "5" }],
				["u3", { t: "int", v: "1" }],
			],
		};
		expect([
			rowNamed(byOwner, group("Owner", "Ada")),
			rowNamed(byOwner, group("Owner", "u1")),
			rowNamed(byOwner, group("Owner", "Grace")),
		]).toEqual([0, 0, undefined]);
	});
});
