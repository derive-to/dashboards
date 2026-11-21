import { describe, expect, it } from "vitest";
import {
	areaDraws,
	type FunnelStep,
	funnelChart,
	gridChart,
	measure,
	type Value,
} from "../src/index";
import { env, stopsOf, table } from "./helpers";

// What a chart writes of a value a float cannot hold, and of a share too small for its tenths:
// the host's own text for the value, every digit of it, and a share that is not nothing.

const usd = measure("Revenue", { currency: "USD" });
const people = measure("People", { whole: true });

/** Two amounts one float stands for (2 to the 53rd), each with the text its answer writes. */
const EXACT = ["$9,007,199,254,740,993.25", "$9,007,199,254,740,992.75"] as const;
const steps: FunnelStep<Value>[] = [
	{ label: "Billed", value: 9_007_199_254_740_992, text: EXACT[0] },
	{ label: "Paid", value: 9_007_199_254_740_992, text: EXACT[1] },
];

/** What a pointer finds on each stop: its values as written. */
const found = (scene: Parameters<typeof stopsOf>[0]) =>
	stopsOf(scene).map((stop) => stop.items.map((item) => item.value));

describe("a value the host has its own text for", () => {
	it("is written as the host writes it on a funnel's steps, every digit", () => {
		expect(found(funnelChart(steps, { measure: usd }, env))).toEqual([[EXACT[0]], [EXACT[1]]]);
	});

	it("is written as the host writes it in a grid's cells and in its highest cell", () => {
		const scene = gridChart(
			{
				rows: [{ label: "Plan" }],
				columns: [{ label: "Billed" }, { label: "Paid" }],
				values: [[9_007_199_254_740_992, 9_007_199_254_740_992]],
				texts: [[EXACT[0], EXACT[1]]],
			},
			{ measure: usd },
			env,
		);
		expect(found(scene)).toEqual([[EXACT[0]], [EXACT[1]]]);
	});
});

describe("a funnel's share that is not nothing", () => {
	it("is never written as nothing: three of a million went on, not 0%, but 0.0003%", () => {
		const scene = funnelChart(
			[
				{ label: "Visited", value: 1_000_000 },
				{ label: "Bought", value: 3 },
			],
			{ measure: people },
			env,
		);
		expect(stopsOf(scene)[1]?.items[0]?.aside).toBe("0.0003% of the first step");
		expect(scene.summary).not.toContain(" 0%");
	});
});

describe("what an area chart draws of a table", () => {
	it.each([
		[
			"bands, of values that add up over several periods",
			table([
				[1, 2, 3],
				[2, 2, 2],
			]),
			"area",
		],
		[
			"lines, of a rate",
			table(
				[
					[0.1, 0.2],
					[0.3, 0.2],
				],
				{ rate: true },
			),
			"lines",
		],
		["columns, of one period", table([[1], [2]]), "columns"],
		[
			"columns, of a series that changes sign",
			table([
				[1, -2, 3],
				[2, 2, 2],
			]),
			"columns",
		],
	])("is %s", (_name, of, form) => {
		expect(areaDraws(of)).toBe(form);
	});
});
