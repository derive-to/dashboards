import { describe, expect, it } from "vitest";
import { columnsOffData } from "../laws/drawn-columns";
import { columnsOwed } from "../laws/merged";
import { adding, asShares } from "../laws/time-shares";
import { columnChart, nearestItem, nearestStop, pairKey } from "../src/index";
import { MARK } from "../src/theme";
import { count, env, first, of, sized, stopsOf, table, texts } from "./helpers";

// One case for each rule a column chart keeps that a law over all data cannot say: how a period
// that is not whole is drawn, what is stacked and what is not, where a loss goes, which end of a
// stack is rounded, when the series are named in a legend and how many it names, and how its
// summary counts one of a thing.

/** The keys of a series' bars in the first buckets of a table from January 2026: its key and the bucket's. */
const keysOf = (series: string, buckets: number) =>
	["2026-01-01", "2026-02-01", "2026-03-01"].slice(0, buckets).map((b) => pairKey(series, b));

/** The bars of one series, by the keys its bars carry. */
const barsOf = (scene: Parameters<typeof of>[0], series: string, buckets: number) =>
	of(scene, "bar", "rect").filter((bar) => keysOf(series, buckets).includes(bar.key ?? ""));

describe("a period that is not whole", () => {
	const { partialFill: faint } = MARK;
	const whole = undefined;
	it.each([
		[
			"still running: the last",
			table([[10, 20, 30, 12]], { running: true }),
			[whole, whole, whole, faint],
		],
		[
			"started part of the way into: the first",
			table([[4, 20, 30, 40]], { late: true }),
			[faint, whole, whole, whole],
		],
	])("is a faint column when %s", (_name, given, opacities) => {
		expect(of(columnChart(given, {}, env), "bar", "rect").map((n) => n.opacity)).toEqual(opacities);
	});
});

describe("what is stacked", () => {
	const two = [
		[10, 20, 30],
		[5, 5, 5],
	];

	it("stands a rate's columns side by side, every bar on the zero line, even asked to stack", () => {
		const scene = columnChart(table(two, { rate: true }), { arrange: "stacked" }, env);
		const bottoms = of(scene, "bar", "rect").map((n) => Math.round(n.y + n.height));
		expect(new Set(bottoms).size).toBe(1);
	});

	it("hangs a loss below zero", () => {
		const scene = columnChart(
			table([
				[10, 20],
				[-5, -8],
			]),
			{},
			env,
		);
		const zero = first(of(scene, "zero", "line"));
		const losses = barsOf(scene, "s1", 2);
		expect(losses).toHaveLength(2);
		expect(Math.min(...losses.map((n) => n.y))).toBeGreaterThanOrEqual(zero.y1 - 0.5);
	});

	it("rounds the top of the positive stack even when a later series hangs below zero", () => {
		const scene = columnChart(
			table([
				[10, 20],
				[5, 5],
				[-3, -4],
			]),
			{},
			env,
		);
		const corners = (series: string) => barsOf(scene, series, 2).map((n) => n.radius);
		const { round } = MARK;
		expect(corners("s0")).toEqual([undefined, undefined]);
		expect(corners("s1")).toEqual([
			[round, round, 0, 0],
			[round, round, 0, 0],
		]);
		expect(corners("s2")).toEqual([
			[0, 0, round, round],
			[0, 0, round, round],
		]);
	});

	it("draws no shares of a whole that has a negative part", () => {
		const scene = columnChart(
			table([
				[10, 10],
				[-5, 5],
			]),
			{ arrange: "share" },
			env,
		);
		expect(stopsOf(scene).map((s) => s.items.map((i) => i.value))).toEqual([
			[],
			["33.33%", "66.67%"],
		]);
	});

	it("ends a scale of shares at the whole: a level marked inside it is drawn, one past it is not", () => {
		const shares = table([
			[10, 10],
			[30, 10],
		]);
		const references = [
			{ value: 0.5, label: "Half" },
			{ value: 2, label: "Twice the whole" },
		];
		const scene = columnChart(shares, { arrange: "share", references }, env);
		expect(texts(scene, "reference")).toEqual(["Half 50%"]);
		expect(texts(scene, "tick").findLast((tick) => tick.endsWith("%"))).toBe("100%");
	});
});

describe("one order for a stack and its names", () => {
	const three = [
		[10, 20],
		[5, 5],
		[3, 4],
	];

	it("lists a stack's parts from its top down, as its end names and its legend read", () => {
		const stacked = columnChart(table(three), {}, env);
		const order = ["Series 3", "Series 2", "Series 1"];
		expect(stopsOf(stacked).map((s) => s.items.map((i) => i.label))).toEqual([order, order]);
		// The end names, read from the top of the plot down.
		const ends = of(stacked, "end-label", "text").toSorted((a, b) => a.y - b.y);
		expect(ends.map((end) => end.key)).toEqual(["s2", "s1", "s0"]);
		const legend = columnChart(table(three), { naming: "legend" }, env);
		expect(texts(legend, "legend")).toEqual(order);
	});

	it("keeps the order given for columns side by side", () => {
		const grouped = columnChart(table(three), { arrange: "grouped" }, env);
		expect(stopsOf(grouped)[0]?.items.map((i) => i.label)).toEqual([
			"Series 1",
			"Series 2",
			"Series 3",
		]);
	});
});

describe("names", () => {
	it("mark a repeated colour on the series that wears it, whatever order the legend reads in", () => {
		// Eight series on six colours: the seventh and eighth repeat the first two. Read from the
		// top down, the legend meets the repeats first; one too narrow names the largest first.
		const eight = Array.from({ length: 8 }, (_v, i) => Array.from({ length: 6 }, () => i + 1));
		for (const width of [900, 260]) {
			const scene = columnChart(table(eight), { naming: "legend" }, { ...env, width });
			const named = of(scene, "legend", "rect");
			const bars = named.flatMap((swatch) => barsOf(scene, String(swatch.key), 1).slice(0, 1));
			expect(named.length).toBeGreaterThan(1);
			expect(named.map((swatch) => swatch.dash)).toEqual(bars.map((bar) => bar.dash));
		}
	});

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
		expect(texts(scene, "legend")).toEqual(["Series 2", "Series 1"]);
	});
});

describe("its summary", () => {
	it.each([
		[
			"one series is the chart itself, not counted",
			[[10, 20, 30]],
			"Column chart of Revenue, January 2026 to March 2026.",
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
		expect(columnChart(table(values), {}, env).summary).toContain(words);
	});
});

/** All drawn bars of the second series, read through the same public pointer functions as a host. */
function sparseReadings(arrange: "grouped" | "stacked") {
	const values = Array.from({ length: 320 }, (_, i) => (i % 7 === 1 ? 90 : null));
	const input = table([values.map(() => 20), values], { grain: "day" });
	const scene = columnChart(input, { arrange }, sized(180, 160));
	const hover = scene.hover;
	if (hover === undefined) throw new Error("Missing chart stops");
	return of(scene, "bar", "rect")
		.filter((rect) => rect.key?.startsWith(pairKey("s1", "")) === true)
		.map((bar) => {
			const at = { x: bar.x + bar.width / 2, y: bar.y + bar.height / 2 };
			const stop = nearestStop(hover, at.x, at.y);
			return nearestItem(stop?.items ?? [], at);
		});
}

it.each(["grouped", "stacked"] as const)(
	"a pointer in a sparse merged %s bar finds a reading from that series",
	(arrange) => {
		const readings = sparseReadings(arrange);
		expect(readings.length).toBeGreaterThan(0);
		for (const item of readings) expect(item).toMatchObject({ key: "s1", value: "$90" });
	},
);

// Found by the share law on CI: a part so small that its share of the whole underflows to zero
// (3e-323 of 12) is still a part. The column has a segment for it, and the shares the law
// checks a chart against count it too.
describe("a part too small for a float's share of its bucket", () => {
	it("is a share above zero, with a segment of its own", () => {
		const given = adding(table([[3e-323], [5], [7]]));
		const scene = columnChart(given, { arrange: "share" }, env);
		expect(asShares(given).series.map((part) => part.values[0] === 0)).toEqual([
			false,
			false,
			false,
		]);
		expect(columnsOffData(scene, columnsOwed(asShares(given), scene, true), true)).toEqual([]);
	});
});
