import type { TileAnswer } from "@derive-to/dashboards-core";
import { ENGLISH, type TileRendererProps } from "@derive-to/dashboards-react";
import { describe, expect, it } from "vitest";
import { stacksSplit } from "../src/bar";
import { toSeries } from "../src/index";
import { tooltipFormat } from "../src/parts";

const usd = { id: "m1", role: "measure", label: "Amount", type: "decimal", unit: "USD" } as const;
const count = { id: "m2", role: "measure", label: "Orders", type: "int" } as const;
describe("chart shapes", () => {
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

	const plain = toSeries({ columns: [count], rows: [[{ t: "int", v: "3" }]] });
	it.each([
		["stack where the answer says the measure adds up", split({ additive: true }), true],
		[
			"stand side by side where the answer says it does not add up: an average's parts make no whole",
			split({ additive: false }),
			false,
		],
		[
			"stand side by side where the answer does not say (an older server): never stacked on a guess",
			split({}),
			false,
		],
		["are not stacked where there is no split", plain, false],
	] as const)("%s", (_case, drawn, stacked) => {
		expect(stacksSplit(drawn)).toBe(stacked);
	});
});
