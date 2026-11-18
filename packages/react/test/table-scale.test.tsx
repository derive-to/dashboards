import type { ResultCell, ResultColumn } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { depthOf, measurable, rangeOf, reachOf, scaleOf } from "../src/renderers/table-scale";

// What a bar in a table's cell is measured against, and how far a value reaches along it.

const count: ResultColumn = { id: "m1", role: "measure", label: "Sessions", type: "int" };
const rate: ResultColumn = {
	id: "c1",
	role: "calc",
	label: "Rate",
	type: "decimal",
	format: "percent",
};
const int = (v: number): ResultCell => ({ t: "int", v: String(v) });
const rows = (values: readonly ResultCell[], total: ResultCell): ResultCell[][] => [
	...values.map((value, i) => [`row ${String(i)}`, value]),
	[{ mark: "all" }, total],
];

describe("what a column's bars are measured against", () => {
	it("is the largest size among its rows, below zero too, the total left out and Other counted", () => {
		const other: ResultCell[] = [{ mark: "other" }, int(120)];
		const given = [...rows([int(40), int(-90), null, int(0)], int(9999)), other];
		expect(scaleOf(given, 1, count)).toBe(120);
	});

	it("is the whole for a percent no row takes past it, and the largest when one does", () => {
		expect(scaleOf(rows([33.2, 64], 30), 1, rate)).toBe(100);
		expect(scaleOf(rows([0.332, 0.64], 0.3), 1, { ...rate, fraction: true })).toBe(1);
		expect(scaleOf(rows([33.2, 250], 30), 1, rate)).toBe(250);
	});

	it("is past measure when an exact amount is larger than a float holds: such a column draws no bar", () => {
		const huge: ResultCell = { t: "decimal", v: `1${"0".repeat(310)}` };
		const scale = scaleOf(rows([huge, int(5)], null), 1, count);
		expect([scale, measurable(scale), reachOf(int(5), scale)]).toEqual([
			Number.POSITIVE_INFINITY,
			false,
			0,
		]);
		expect(measurable(scaleOf(rows([int(40)], null), 1, count))).toBe(true);
	});

	it("passes over a cell that is not a number, as it passes over an empty one: the others keep their bars and shades", () => {
		const given = rows([1, Number.NaN, 5, 3], null);
		const scale = scaleOf(given, 1, count);
		expect([scale, reachOf(5, scale), reachOf(Number.NaN, scale)]).toEqual([5, 1, 0]);
		const range = rangeOf(given, 1);
		expect(range).toEqual({ least: 1, most: 5 });
		expect([depthOf(1, range), depthOf(3, range), depthOf(Number.NaN, range)]).toEqual([
			0,
			0.5,
			undefined,
		]);
	});

	it("is nothing for a column with no value: no bar reaches along it", () => {
		expect(scaleOf(rows([null, null], null), 1, count)).toBe(0);
		expect(reachOf(int(5), 0)).toBe(0);
	});
});

describe("how far a value reaches along its column's scale", () => {
	const VALUES = [0, 1, 2.5, 40, 99.9, 100, -100, -3];

	it("is nothing for zero and for no value, all of it for the largest, and never past the end", () => {
		expect([reachOf(int(0), 100), reachOf(null, 100), reachOf(int(100), 100)]).toEqual([0, 0, 1]);
		expect(reachOf(int(250), 100)).toBe(1);
	});

	it("never falls as a value's size grows, and reads a value below zero by its size", () => {
		const bySize = VALUES.toSorted((a, b) => Math.abs(a) - Math.abs(b));
		const reaches = bySize.map((value) => reachOf(value, 100));
		expect(reaches).toEqual(reaches.toSorted((a, b) => a - b));
		expect(reachOf(-40, 100)).toBe(reachOf(40, 100));
	});
});

describe("how deep a cell is shaded", () => {
	it("is where its value stands between its column's least and most, the total left out of both", () => {
		const range = rangeOf(rows([2, 4, null, 3], 99), 1);
		expect(range).toEqual({ least: 2, most: 4 });
		expect([depthOf(2, range), depthOf(4, range), depthOf(3, range)]).toEqual([0, 1, 0.5]);
	});

	it("stands halfway for a value halfway between two ends a float can barely hold", () => {
		const range = { least: -1e308, most: 1e308 };
		expect([depthOf(-1e308, range), depthOf(0, range), depthOf(1e308, range)]).toEqual([0, 0.5, 1]);
	});

	it("tells apart the smallest floats there are, either side of zero", () => {
		const range = { least: -5e-324, most: 5e-324 };
		expect([depthOf(-5e-324, range), depthOf(0, range), depthOf(5e-324, range)]).toEqual([
			0, 0.5, 1,
		]);
	});

	it("is full for a column of one value, and nothing for a cell with no value or a column with none", () => {
		expect(depthOf(7, rangeOf(rows([7, 7], 14), 1))).toBe(1);
		expect(depthOf(null, { least: 0, most: 1 })).toBeUndefined();
		const none = rangeOf(rows([null], null), 1);
		expect(none).toBeUndefined();
		expect(depthOf(7, none)).toBeUndefined();
	});
});
