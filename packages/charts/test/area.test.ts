import { describe, expect, it } from "vitest";
import { areaChart, renderSvg, THEMES } from "../src/index";
import { MARK } from "../src/theme";
import { count, env, first, of, stopsOf, table, texts, times } from "./helpers";

// One case for each rule a stacked area chart keeps that a law over all data cannot say: what
// it draws instead when bands would mean nothing, where a band breaks, how a late start is
// drawn, how its one series is named, what it is read against, and how its summary counts one
// of a thing.

const two = [
	[10, 20, 30],
	[5, 5, 5],
];

describe("what it draws instead of bands", () => {
	it("draws lines for a rate, since a rate on top of a rate means nothing", () => {
		const scene = areaChart(table(two, { rate: true }), {}, env);
		expect(count(scene, "band")).toBe(0);
		expect(count(scene, "line")).toBe(2);
	});

	it("draws a column for one period, not an area with no width", () => {
		const scene = areaChart(table([[10], [5]]), {}, env);
		expect(count(scene, "band")).toBe(0);
		expect(count(scene, "bar")).toBe(2);
	});

	it("draws columns where a series changes sign, since a band from a gain to a loss would cross the others", () => {
		const scene = areaChart(
			table([
				[10, -20, 30],
				[5, 5, 5],
			]),
			{},
			env,
		);
		expect(count(scene, "band")).toBe(0);
		expect(count(scene, "bar")).toBe(6);
	});
});

describe("a band", () => {
	it("is a tint under an edge in its series' own colour at full strength, which is what tells it from the next", () => {
		const scene = areaChart(table(two), {}, env);
		const bands = of(scene, "band", "path");
		const edges = of(scene, "edge", "path");
		expect(bands.map((band) => band.opacity)).toEqual([MARK.areaFill, MARK.areaFill]);
		expect(edges.map((edge) => [edge.stroke, edge.opacity, edge.strokeWidth])).toEqual(
			bands.map((band) => [band.fill, undefined, MARK.context]),
		);
		expect(new Set(edges.map((edge) => edge.stroke)).size).toBe(2);
	});

	it("has its edge drawn over every tint, so none lies under the band above it", () => {
		const svg = renderSvg(areaChart(table(two), {}, env), { theme: THEMES.light, id: "a" });
		const drawn = [...svg.matchAll(/data-part="(band|edge)"/gu)].map((part) => part[1]);
		expect(drawn).toEqual(["band", "band", "edge", "edge"]);
	});
});

describe("a bucket the data skips", () => {
	it("breaks the stacked bands, as it breaks a line", () => {
		const gapped = table(
			[
				[10, 20, 0, 0, 30, 40],
				[5, 5, 0, 0, 5, 5],
			],
			{ grain: "day", skip: [2, 3] },
		);
		expect(times(first(of(areaChart(gapped, {}, env), "band", "path")).d, "M")).toBe(2);
	});
});

describe("a period the data starts part of the way into", () => {
	it("draws the first step faint, up to the second stop", () => {
		const scene = areaChart(table(two, { late: true }), {}, env);
		const faint = first(of(scene, "open", "group"));
		const second = first(stopsOf(scene).slice(1));
		expect(faint.opacity).toBe(MARK.partialFill);
		expect(first(of(scene, "open", "line"))).toMatchObject({ x1: second.x, dash: MARK.moment });
		expect(faint.clip).toMatchObject({ x: scene.plot.x - 2, width: second.x - scene.plot.x + 2 });
	});
});

describe("names", () => {
	it("are no legend for one series, even when its last value is missing", () => {
		const scene = areaChart(table([[10, 20, null]]), {}, env);
		expect(count(scene, "legend")).toBe(0);
		expect(count(scene, "end-label")).toBe(0);
	});
});

describe("references", () => {
	it("are drawn over the bands, line and name", () => {
		const scene = areaChart(table(two), { references: [{ value: 30, label: "Goal" }] }, env);
		expect(of(scene, "reference", "line")).toHaveLength(1);
		expect(texts(scene, "reference")).toEqual(["Goal $30"]);
	});
});

describe("its summary", () => {
	it.each([
		[
			"one series is the chart itself, not counted",
			[[10, 20, 30]],
			"Stacked area chart of Revenue, January 2026 to March 2026.",
		],
		["one value missing inside a series is one value", [[10, null, 30]], "No value: 1 value."],
		[
			"one series with no value is one series",
			[
				[10, 20],
				[null, null],
			],
			"No value: 1 series.",
		],
	])("counts one of a thing as one: %s", (_name, values, words) => {
		expect(areaChart(table(values), {}, env).summary).toContain(words);
	});
});
