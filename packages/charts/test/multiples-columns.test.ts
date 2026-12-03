import { describe, expect, it } from "vitest";
import {
	type ChartInputError,
	type HoverStop,
	litNodes,
	multiplesChart,
	nearestStop,
	pairKey,
	type Scene,
	seriesPaint,
} from "../src/index";
import { MARK } from "../src/theme";
import { count, first, of, sized, stopsOf, table, texts } from "./helpers";

// One case for each rule small multiples of columns (`shape: "columns"`) keep that a law over
// all data cannot say: that equal values stand equally tall in every panel, that zero is always
// on the scale, what a measure that does not add up draws, the one colour, how a period that is
// not whole and a loss are drawn, what a pointer finds and what lights, the levels, the words,
// and what is refused.

const wide = sized(720, 420);
const columns = { shape: "columns" as const };

const TWO = [
	[10, 20],
	[20, 5],
];

/** A panel's bars, by its series' key, in the buckets' order. */
const barsOf = (scene: Scene, series: string) =>
	of(scene, "bar", "rect").filter((bar) => bar.key?.startsWith(pairKey(series, "")) === true);

/** The plot a stop says it is in. */
const plotIn = (stop: HoverStop) => first(stop.plot === undefined ? [] : [stop.plot]);

/** What a pointer finds on a chart: it has one, or the test fails here. */
const hoverOf = (scene: Scene) => first(scene.hover === undefined ? [] : [scene.hover]);

/** The zero line of each panel, panel by panel. */
const zeros = (scene: Scene) =>
	of(scene, "series", "group").map((group) =>
		first(of({ ...scene, nodes: [group] }, "zero", "line")),
	);

// Vitest types its asymmetric matcher as any; toThrow reads the exception name and field.
const invalid = (field: string): Pick<ChartInputError, "field" | "name"> =>
	expect.objectContaining({ name: "ChartInputError", field }) as Pick<
		ChartInputError,
		"field" | "name"
	>;

describe("small multiples of columns", () => {
	const scene = multiplesChart(table(TWO), columns, wide);

	it("stand each panel's columns on its zero line, a column a bucket, keyed by series and bucket", () => {
		const [zero0, zero1] = zeros(scene);
		const bottoms = (series: string) => barsOf(scene, series).map((bar) => bar.y + bar.height);
		expect(bottoms("s0")).toEqual([zero0?.y1, zero0?.y1]);
		expect(bottoms("s1")).toEqual([zero1?.y1, zero1?.y1]);
		expect(of(scene, "bar", "rect").map((bar) => bar.key)).toEqual([
			pairKey("s0", "2026-01-01"),
			pairKey("s0", "2026-02-01"),
			pairKey("s1", "2026-01-01"),
			pairKey("s1", "2026-02-01"),
		]);
	});

	it("draw equal values equally tall in every panel, and twice a value twice as tall", () => {
		const ten = first(barsOf(scene, "s0")).height;
		const twenty = first(barsOf(scene, "s0").slice(1)).height;
		const other = first(barsOf(scene, "s1")).height;
		expect(other).toBeCloseTo(twenty, 9);
		expect(twenty).toBeCloseTo(2 * ten, 9);
	});

	it("draw no line, wash or end dot", () => {
		expect([count(scene, "line"), count(scene, "wash"), count(scene, "end")]).toEqual([0, 0, 0]);
	});

	it("keep zero on every panel's scale, however far above it the values sit", () => {
		const high = [
			[900, 950, 1000],
			[920, 980, 940],
		];
		expect(of(multiplesChart(table(high), columns, wide), "zero", "line")).toHaveLength(2);
	});

	it("wear the chart's one colour in every panel", () => {
		const fills = new Set(of(scene, "bar", "rect").map((bar) => bar.fill));
		expect(fills).toEqual(new Set([seriesPaint(0)]));
		const third = multiplesChart(table(TWO), { ...columns, slot: 2 }, wide);
		expect(new Set(of(third, "bar", "rect").map((bar) => bar.fill))).toEqual(
			new Set([seriesPaint(2)]),
		);
	});

	it("draw a period still running as a faint column, and say so far beside the value", () => {
		const running = multiplesChart(table(TWO, { running: true }), columns, wide);
		expect(of(running, "bar", "rect").map((bar) => bar.opacity)).toEqual([
			undefined,
			MARK.partialFill,
			undefined,
			MARK.partialFill,
		]);
		expect(texts(running, "value")).toEqual(["$20 so far", "$5 so far"]);
	});

	it("hang a loss below its panel's zero line", () => {
		const loss = multiplesChart(table([[10, -5]]), columns, wide);
		const zero = first(zeros(loss)).y1;
		const gain = first(barsOf(loss, "s0"));
		const lost = first(barsOf(loss, "s0").slice(1));
		expect(gain.y + gain.height).toBe(zero);
		expect(lost.y).toBe(zero);
	});

	it("draw a dashed level across every panel", () => {
		const references = [{ label: "Goal", value: 15 }];
		const levelled = multiplesChart(table(TWO), { ...columns, references }, wide);
		const lines = of(levelled, "reference", "line");
		expect(lines).toHaveLength(2);
		expect(new Set(lines.map((line) => line.dash))).toEqual(new Set([MARK.dash]));
	});
});

describe("what small multiples of columns say", () => {
	it("say what small multiples of lines say", () => {
		const given = table(TWO);
		expect(multiplesChart(given, columns, wide).summary).toBe(
			multiplesChart(given, {}, wide).summary,
		);
	});

	it("say that panels on their own scales cannot be compared by height", () => {
		const own = multiplesChart(table(TWO), { ...columns, shared: false }, wide);
		expect(own.summary).toContain(
			"Each panel has its own scale, so heights cannot be compared across panels",
		);
		// On its own scale each panel's tallest column is as tall as the other's.
		const tallest = (series: string) => Math.max(...barsOf(own, series).map((bar) => bar.height));
		expect(tallest("s0")).toBeCloseTo(tallest("s1"), 9);
	});

	it("say that a column is an average where more buckets than pixels share one", () => {
		const days = Array.from({ length: 400 }, (_v, i) => 10 + (i % 7));
		const merged = multiplesChart(table([days, days], { grain: "day" }), columns, sized(360, 240));
		expect(barsOf(merged, "s0").length).toBeLessThan(400);
		expect(merged.summary).toContain("Merged: each column is the average of");
		expect(first(stopsOf(merged)).note).toContain("drawn as an average of");
	});

	it("reach their scale to the columns as drawn, not to a day's own peak a column averages away", () => {
		// A thousand on every other day: 1000 * (1 - i % 2) is 1000, 0, 1000, 0...
		const spiky = Array.from({ length: 400 }, (_v, i) => 1000 * (1 - (i % 2)));
		const merged = multiplesChart(
			table([spiky, spiky], { grain: "day" }),
			columns,
			sized(360, 240),
		);
		const plot = plotIn(first(stopsOf(merged)));
		const tallest = Math.max(...barsOf(merged, "s0").map((bar) => bar.height));
		expect(texts(merged, "tick")).not.toContain("$1K");
		expect(tallest).toBeGreaterThan(plot.height / 2);
	});
});

describe("a pointer on small multiples of columns", () => {
	const scene = multiplesChart(table(TWO), columns, wide);
	const hover = hoverOf(scene);

	it("finds, in a column, that panel's value at that bucket", () => {
		const found = of(scene, "bar", "rect").map((bar) => {
			const stop = nearestStop(hover, bar.x + bar.width / 2, bar.y + bar.height / 2);
			return [stop?.key, stop?.items.map((item) => item.value)];
		});
		expect(found).toEqual([
			[pairKey("s0", "2026-01-01"), ["$10"]],
			[pairKey("s0", "2026-02-01"), ["$20"]],
			[pairKey("s1", "2026-01-01"), ["$20"]],
			[pairKey("s1", "2026-02-01"), ["$5"]],
		]);
	});

	it("finds a short column from anywhere over it in its panel", () => {
		const short = first(barsOf(scene, "s1").slice(1));
		const plot = plotIn(first(stopsOf(scene).slice(3)));
		const stop = nearestStop(hover, short.x + short.width / 2, plot.y + 1);
		expect(stop?.key).toBe(pairKey("s1", "2026-02-01"));
	});

	// A bucket with no value has no stop in a panel, so its room in a column it shares was no
	// bucket's. 120 days in a picture 120 wide share columns in threes; with 31 January and
	// 1 February missing, a pointer at the left end of their column, at 52.0, was nearer the
	// middle of 30 January (51.4), a day of the column before, than of 2 February (53.5), the one
	// day drawn in it.
	it("finds, from the end of a shared column, the bucket drawn in it, where the column's first buckets have no value", () => {
		const tens = (length: number) => Array.from({ length }, () => 10);
		const days = [...tens(30), null, null, ...tens(88)];
		const merged = multiplesChart(table([days], { grain: "day" }), columns, sized(120, 160));
		const column = first(
			barsOf(merged, "s0").filter((bar) => bar.key === pairKey("s0", "2026-01-31")),
		);
		const stop = nearestStop(hoverOf(merged), column.x, column.y + column.height / 2);
		expect(stop?.key).toBe(pairKey("s0", "2026-02-02"));
	});

	it("lights the column's band down its own panel, not a hairline", () => {
		const stop = first(stopsOf(scene).slice(2));
		const lit = litNodes(scene, stop);
		const plot = plotIn(stop);
		expect(lit).toHaveLength(1);
		expect(lit[0]).toMatchObject({ kind: "rect", part: "guide", y: plot.y, height: plot.height });
		expect(plot).not.toEqual(scene.plot);
	});
});

describe("a measure that does not add up", () => {
	it("keeps its lines when asked for columns: a rate's columns would read as amounts", () => {
		const rates = table(TWO, { rate: true });
		const asked = multiplesChart(rates, columns, wide);
		expect(count(asked, "bar")).toBe(0);
		expect(asked.nodes).toEqual(multiplesChart(rates, {}, wide).nodes);
	});
});

describe("the shape small multiples take", () => {
	it("is lines as today when left out, or asked for by name", () => {
		const given = table(TWO);
		expect(multiplesChart(given, { shape: "line" }, wide).nodes).toEqual(
			multiplesChart(given, {}, wide).nodes,
		);
	});

	it("is refused when it is neither a line nor columns", () => {
		// @ts-expect-error The runtime entry point checks JavaScript too.
		expect(() => multiplesChart(table(TWO), { shape: "bars" }, wide)).toThrow(invalid("shape"));
	});
});
