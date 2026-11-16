import type { TileAnswer } from "@derive-to/dashboards-core";
import { ENGLISH, type TileRendererProps } from "@derive-to/dashboards-react";
import { describe, expect, it } from "vitest";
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
