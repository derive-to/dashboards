import { describe, expect, it } from "vitest";
import { defineModel, resultColumns } from "../src/index";

// A measure over a column says what its values are amounts of, whatever its aggregate: an
// average of dollars is dollars, and so is the amount nine in ten fall under.

const amount = { of: "cents", unit: "USD" } as const;
const model = defineModel({
	version: 1,
	sources: {
		order: {
			table: "orders",
			in: "main",
			key: ["id"],
			measures: {
				total: { kind: "sum", ...amount, numeric: "float", merge: "sum" },
				least: { kind: "min", ...amount, numeric: "float", merge: "min" },
				most: { kind: "max", ...amount, numeric: "float", merge: "max" },
				typical: { kind: "avg", ...amount, numeric: "float", merge: "none" },
				high: { kind: "percentile", ...amount, p: 90, merge: "none" },
				plain: { kind: "avg", of: "cents", numeric: "float", merge: "none" },
				count: { kind: "count", merge: "sum" },
			},
			dimensions: {},
		},
	},
});

describe("a measure's unit", () => {
	it("is on the answer's column for every aggregate over a column that declares one, and no other", () => {
		const names = ["total", "least", "most", "typical", "high", "plain", "count"] as const;
		const columns = resultColumns(model, {
			kind: "aggregate",
			source: "order",
			measures: [
				{ id: "m1", measure: "order.total" },
				{ id: "m2", measure: "order.least" },
				{ id: "m3", measure: "order.most" },
				{ id: "m4", measure: "order.typical" },
				{ id: "m5", measure: "order.high" },
				{ id: "m6", measure: "order.plain" },
				{ id: "m7", measure: "order.count" },
			],
		});
		expect(columns.map((column, i) => [names[i], column.unit])).toEqual([
			["total", "USD"],
			["least", "USD"],
			["most", "USD"],
			["typical", "USD"],
			["high", "USD"],
			["plain", undefined],
			["count", undefined],
		]);
	});
});
