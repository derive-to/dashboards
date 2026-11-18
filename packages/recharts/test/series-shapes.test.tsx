import type { TileAnswer } from "@derive-to/dashboards-core";
import { ENGLISH, type TileRendererProps } from "@derive-to/dashboards-react";
import { describe, expect, it } from "vitest";
import { stacksSplit } from "../src/bar";
import { toSeries } from "../src/index";
import { tooltipFormat } from "../src/parts";

type Rows = Pick<TileAnswer, "columns" | "rows">;

const usd = { id: "m1", role: "measure", label: "Amount", type: "decimal", unit: "USD" } as const;
const count = { id: "m2", role: "measure", label: "Orders", type: "int" } as const;
const share = {
	id: "m3",
	role: "measure",
	label: "Paid",
	type: "decimal",
	format: "percent",
} as const;

describe("chart shapes", () => {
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

	it("shows the exact cell in a tooltip, even from a copy of the point", () => {
		const answer = {
			columns: [{ id: "d1", role: "dimension", label: "Month", type: "string" }, usd, count],
			rows: [["Oct", { t: "decimal", v: "9007199254740993" }, 7]],
		} as unknown as TileAnswer;
		const drawn = toSeries(answer, { locale: "en-US" });
		const props = { answer, locale: "en-US", messages: ENGLISH } as unknown as TileRendererProps;
		const format = tooltipFormat(props, drawn);
		const copy = { ...drawn.points[0] };
		expect(format(9007199254740992, "Amount", { dataKey: "m1", payload: copy })).toBe(
			"$9,007,199,254,740,993",
		);
		expect(format(7, "Orders", { dataKey: "m2", payload: copy })).toBe("7");
	});
});

describe("a split's parts", () => {
	/** Hours by week, split by status, with what the answer says of whether hours add up. */
	const split = (said: { additive?: boolean }) =>
		toSeries({
			columns: [
				{ id: "t", role: "time", label: "Week", type: "time", grain: "week" },
				{ id: "d1", role: "dimension", label: "Status", type: "string" },
				{ id: "m1", role: "measure", label: "Hours", type: "decimal", ...said },
			],
			rows: [
				["2026-11-02", "open", 3],
				["2026-11-02", "done", 5],
			],
		});

	it("stack where the answer says the measure adds up", () => {
		expect(stacksSplit(split({ additive: true }))).toBe(true);
	});

	it("stand side by side where the answer says the measure does not add up: an average's parts make no whole", () => {
		expect(stacksSplit(split({ additive: false }))).toBe(false);
	});

	it("stand side by side where the answer does not say (one from an older server): never stacked on a guess", () => {
		expect(stacksSplit(split({}))).toBe(false);
	});

	it("are not stacked where there is no split", () => {
		const plain = toSeries({ columns: [count], rows: [[{ t: "int", v: "3" }]] });
		expect(stacksSplit(plain)).toBe(false);
	});
});
