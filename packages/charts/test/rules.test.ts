import { describe, expect, it } from "vitest";
import {
	areaChart,
	barChart,
	columnChart,
	gridChart,
	lineChart,
	measure,
	paintsOf,
	renderSvg,
	seriesPaint,
	statTile,
	valueAxis,
} from "../src/index";
import { count, env, first, idOf, lateStart, of, table, times, usd } from "./helpers";

// One case for each rule an independent review broke, written before its fix was trusted.

describe("a bucket the data skips", () => {
	// Six days with the third and fourth left out.
	const gapped = table([[10, 20, 0, 0, 30, 40]], { grain: "day", skip: [2, 3] });

	it("breaks the wash and the comparison line, as it breaks the line", () => {
		const withBefore = { ...gapped, series: [{ ...first(gapped.series), previous: [5, 6, 7, 8] }] };
		const scene = lineChart(withBefore, { wash: true }, env);
		expect(times(first(of(scene, "line", "path")).d, "M")).toBe(2);
		expect(times(first(of(scene, "wash", "path")).d, "M")).toBe(2);
		expect(times(first(of(scene, "before", "path")).d, "M")).toBe(2);
	});

	it("breaks stacked bands, and no dotted step is drawn across it", () => {
		const two = table(
			[
				[10, 20, 0, 0, 30, 40],
				[5, 5, 0, 0, 5, 5],
			],
			{ grain: "day", skip: [2, 3] },
		);
		expect(times(first(of(areaChart(two, {}, env), "band", "path")).d, "M")).toBe(2);
		// The running last day follows a skipped one: its value is a dot, with no step to it.
		const open = table([[10, 20, 30, 0, 12]], { grain: "day", skip: [3], running: true });
		expect(of(lineChart(open, {}, env), "line", "path").map((n) => n.dash)).toEqual([undefined]);
	});
});

describe("a period the data starts part of the way into", () => {
	const late = lateStart(table([[4, 20, 30, 40]]));

	it("is a dotted first step on a line, a faint column, and left out of a tile", () => {
		expect(of(lineChart(late, {}, env), "line", "path").map((n) => n.dash)).toEqual([
			undefined,
			"1 5",
		]);
		expect(of(columnChart(late, {}, env), "bar", "rect").map((n) => n.opacity)).toEqual([
			0.45,
			undefined,
			undefined,
			undefined,
		]);
		const tile = statTile(late, { label: "MRR", measure: usd, value: 40 }, env);
		expect(tile.hover?.stops).toHaveLength(3);
		expect(lineChart(late, {}, env).hover?.stops[0]?.note).toBe("part of the period");
	});
});

describe("what cannot be drawn", () => {
	it("a number that is not finite is a missing value, in every kind", () => {
		const scene = lineChart(table([[10, Number.NaN, Number.POSITIVE_INFINITY, 40]]), {}, env);
		expect(renderSvg(scene)).not.toMatch(/NaN|Infinity/u);
		expect(scene.hover?.stops.map((s) => s.items.length)).toEqual([1, 0, 0, 1]);
		const bars = barChart(
			[{ label: "A", value: Number.NaN, against: Number.NaN }],
			{ measure: usd },
			env,
		);
		expect(count(bars, "bar")).toBe(0);
	});

	it("shares of a whole with a negative part are not drawn at all", () => {
		const scene = columnChart(
			table([
				[10, 10],
				[-5, 5],
			]),
			{ arrange: "share" },
			env,
		);
		expect(scene.hover?.stops.map((s) => s.items.map((i) => i.value))).toEqual([
			[],
			["66.7%", "33.3%"],
		]);
	});

	it("one period is a column, not an area with no width", () => {
		const scene = areaChart(table([[10], [5]]), {}, env);
		expect(count(scene, "bar")).toBe(2);
	});
});

describe("names", () => {
	it("go in a legend when a stacked series has no value at the last column", () => {
		const scene = columnChart(
			table([
				[10, 20, 30],
				[5, 5, null],
			]),
			{},
			env,
		);
		expect(count(scene, "end-label")).toBe(0);
		expect(of(scene, "legend", "text").map((n) => n.text)).toEqual(["Series 1", "Series 2"]);
	});

	it("go in a legend when asked for at the ends with no room there", () => {
		const many = table(Array.from({ length: 30 }, (_v, i) => [i, i + 1, i + 2]));
		const scene = lineChart(many, { labels: "end" }, env);
		expect(count(scene, "end-label")).toBe(0);
		expect(count(scene, "legend")).toBeGreaterThan(0);
	});

	it("are cut to the legend's width", () => {
		const long = {
			...first(table([[1, 2]]).series),
			label: "A very long name for a series ".repeat(4),
		};
		const narrow = { ...env, width: 320, height: 200 };
		const scene = columnChart(
			{ ...table([[1, 2]]), series: [long, { ...long, key: "b", slot: 1 }] },
			{},
			narrow,
		);
		const widest = Math.max(
			...of(scene, "legend", "text").map((n) => n.x + env.measure(n.text, { size: n.size })),
		);
		expect(widest).toBeLessThanOrEqual(320);
	});
});

describe("the value axis", () => {
	it("is round even with room for two ticks only", () => {
		expect(valueAxis([4870], { zero: "always", count: 2 }).ticks).toEqual([0, 5000]);
		expect(
			valueAxis([0.2, 1.1, -0.1], { zero: "near", count: 2, whole: true }).ticks.length,
		).toBeLessThanOrEqual(3);
	});

	it("names no two ticks alike", () => {
		const close = table([[1_000_000, 1_000_400]]);
		const whole = { ...first(close.series), measure: measure("Users", { whole: true }) };
		const scene = lineChart({ ...close, series: [whole] }, { labels: "none" }, env);
		const names = of(scene, "tick", "text").map((n) => n.text);
		expect(new Set(names).size).toBe(names.length);
	});
});

describe("colour and ids", () => {
	it("a slot is a whole place from zero up, whatever number it is", () => {
		expect(seriesPaint(-1)).toBe("--dd-series-6");
		expect(seriesPaint(2.5)).toBe("--dd-series-3");
		const series = (slot: number) => ({ key: "k", label: "L", values: [], measure: usd, slot });
		expect(new Set(paintsOf([series(-1), series(5)])).size).toBe(2);
	});

	it("two pictures given no prefix do not share ids, and the same picture keeps its own", () => {
		const one = renderSvg(lineChart(table([[1, 2, 3]]), {}, env));
		const other = renderSvg(lineChart(table([[3, 2, 1]]), {}, env));
		expect(idOf(one)).not.toBe(idOf(other));
		expect(renderSvg(lineChart(table([[1, 2, 3]]), {}, env))).toBe(one);
	});

	it("leaves out characters XML does not allow", () => {
		const svg = renderSvg(lineChart(table([[1, 2]]), { title: "A\u000Bb\u0000c" }, env));
		expect(svg).toContain(">Abc<");
	});
});

describe("what a chart says of itself", () => {
	it("says so far of a last value whose period is still running", () => {
		const scene = lineChart(table([[10, 20, 30, 12]], { running: true }), {}, env);
		expect(scene.summary).toContain("went from $10 to $12 so far");
	});

	it("names the highest bar by value, and says how many rows are shown", () => {
		const given = barChart(
			[
				{ label: "Small", value: 1 },
				{ label: "Big", value: 100 },
			],
			{ measure: usd, sort: "given" },
			env,
		);
		expect(given.summary).toContain("Highest: Big, $100.");
		const rows = Array.from({ length: 30 }, (_v, i) => ({ label: `Row ${String(i)}`, value: i }));
		const cut = barChart(rows, { measure: usd }, env);
		expect(cut.summary).toContain(`${String(count(cut, "bar"))} of 30 rows shown`);
		expect(first(of(cut, "more", "text")).text).toBe(`and ${String(30 - count(cut, "bar"))} more`);
	});

	it("a grid of very many columns still has cells of some size", () => {
		const scene = gridChart(
			{
				rows: ["a", "b"],
				columns: Array.from({ length: 400 }, (_v, i) => String(i)),
				values: [Array.from({ length: 400 }, (_v, i) => i), Array.from({ length: 400 }, () => 1)],
			},
			{ measure: usd },
			env,
		);
		expect(Math.min(...of(scene, "cell", "rect").map((n) => n.width))).toBeGreaterThan(0);
	});
});
