import { describe, expect, it } from "vitest";
import {
	INK,
	MUTED,
	measure,
	type ScatterPoint,
	type Scene,
	scatterChart,
	type Value,
} from "../src/index";
import { count, env, first, of, sized, stopsOf, texts } from "./helpers";

// One case for each rule of a scatter that a law over all data cannot say: which dots are named
// and how, that no size is capped and when sizes are drawn at all, when a legend appears and how
// it counts the groups it has no room for, what the summary dares to say, and what the axes and
// a pointer read.

const seats = measure("Seats", { whole: true });
const revenue = measure("Revenue", { currency: "USD" });
const tickets = measure("Tickets", { whole: true });
const plain = { x: seats, y: revenue };
const bySize = { ...plain, size: tickets };

/** Each dot's radius by its point's label. */
/** Each dot's radius by its key, as far as its colour reaches: a ring is drawn inside a full dot's edge. */
const radii = (scene: Scene) =>
	Object.fromEntries(
		of(scene, "dot", "circle").map((d) => [
			d.key ?? "",
			d.fill === "--dd-surface" ? d.r + (d.strokeWidth ?? 0) / 2 : d.r - (d.strokeWidth ?? 0) / 2,
		]),
	);

/** How many sizes the dots are drawn at. */
const widths = (scene: Scene) => new Set(of(scene, "dot", "circle").map((d) => d.r)).size;

/** Points on a line that rises, or one that wobbles with no direction. */
const rising = (length: number): ScatterPoint<Value>[] =>
	Array.from({ length }, (_v, i) => ({
		label: `P${String(i)}`,
		x: i * 10,
		y: i * 100 + (i % 3) * 20,
	}));
const FLAT: ScatterPoint<Value>[] = [3, 9, 1, 8, 2, 9, 1, 7].map((y, i) => ({
	label: `F${String(i)}`,
	x: i,
	y,
}));

/** Twenty ordinary sizes and one huge one. */
const withOutlier = (huge: number): ScatterPoint<Value>[] => [
	...Array.from({ length: 20 }, (_v, i) => ({ label: `A${String(i)}`, x: i, y: i, size: 10 + i })),
	{ label: "Huge", x: 30, y: 30, size: huge },
];

/** Points in groups, by name. */
const grouped = (groups: readonly string[]): ScatterPoint<Value>[] =>
	groups.map((group, i) => ({ label: `G${String(i)}`, x: i, y: i * i, group }));

describe("a scatter", () => {
	it("names the dots listed by key, in the order given", () => {
		const points = rising(20).map((p, i) => ({ ...p, key: `k${String(i)}` }));
		const scene = scatterChart(points, { ...plain, named: ["k7", "k3", "P5"] }, env);
		expect(texts(scene, "name")).toEqual(["P7", "P3"]);
	});

	it("names at most eight notable dots by default, and more when asked for all", () => {
		const notable = texts(scatterChart(rising(20), plain, env), "name").length;
		const all = texts(scatterChart(rising(20), { ...plain, named: "all" }, env), "name").length;
		expect(notable).toBeLessThanOrEqual(8);
		expect(all).toBeGreaterThan(notable);
	});

	it("sets a dot's name as a name, and an axis's name as smaller grey words", () => {
		const scene = scatterChart(rising(6), plain, env);
		const name = first(of(scene, "name", "text"));
		const axis = first(of(scene, "axis-name", "text"));
		expect([name.fill, axis.fill]).toEqual([INK, MUTED]);
		expect(axis.size).toBeLessThan(name.size);
	});

	it.each([
		["one group", ["Team", "Team"], 0],
		["two groups", ["Team", "Starter"], 2],
	])("names groups in a legend only when there is more than one (%s)", (_name, groups, legend) => {
		expect(texts(scatterChart(grouped(groups), plain, env), "legend")).toHaveLength(legend);
	});

	it("counts after the legend's last name the groups it has no room for", () => {
		const nine = grouped(Array.from({ length: 9 }, (_v, i) => `Customer segment ${String(i + 1)}`));
		const scene = scatterChart(nine, plain, { ...env, width: 320, height: 200 });
		const named = texts(scene, "legend").length;
		expect(texts(scene, "more")).toEqual([`and ${String(9 - named)} more`]);
	});

	it.each([
		["in two rows when they fit", 320, 200, [2, 5]],
		["in one row when two leave the plot no room", 900, 150, [1, 5]],
		["not at all when one row leaves no room, and every dot in one colour", 900, 130, [0, 1]],
	])("names five groups %s", (_name, width, height, drawn) => {
		const five = grouped(Array.from({ length: 15 }, (_v, i) => `Segment ${String((i % 5) + 1)}`));
		const scene = scatterChart(five, { ...plain, title: "A title" }, sized(width, height));
		const rows = new Set(of(scene, "legend", "text").map((t) => t.y)).size;
		expect([rows, new Set(of(scene, "dot", "circle").map((d) => d.fill)).size]).toEqual(drawn);
	});

	it.each([
		[
			"counts the groups it tells apart",
			320,
			200,
			"Scatter of Revenue against Seats, 15 points, 5 groups.",
		],
		[
			"says no groups where it has no room to tell them apart",
			900,
			130,
			"Scatter of Revenue against Seats, 15 points.",
		],
	])("%s", (_name, width, height, said) => {
		const five = grouped(Array.from({ length: 15 }, (_v, i) => `Segment ${String((i % 5) + 1)}`));
		expect(
			scatterChart(five, { ...plain, title: "A title" }, sized(width, height)).summary,
		).toContain(said);
	});

	it("says no group for one that holds every dot", () => {
		expect(scatterChart(grouped(["Team", "Team"]), plain, env).summary).not.toContain("group");
	});

	it("paints one group that holds every dot in the chart's own colour, unless the group asks for one", () => {
		const fills = (points: readonly ScatterPoint<Value>[]) =>
			of(scatterChart(points, { ...plain, slot: 3 }, env), "dot", "circle").map((d) => d.fill);
		const team = grouped(["Team", "Team"]);
		expect(fills(team)).toEqual(["--dd-series-4", "--dd-series-4"]);
		expect(fills(team.map((p) => ({ ...p, slot: 1 })))).toEqual(["--dd-series-2", "--dd-series-2"]);
	});

	it("draws and keys a group in the colour its first point that asks for one brings", () => {
		const points: ScatterPoint<Value>[] = [
			{ label: "T1", x: 1, y: 1, group: "Team" },
			{ label: "T2", x: 2, y: 4, group: "Team", color: "#7c3aed", slot: 1 },
			{ label: "T3", x: 3, y: 2, group: "Team", slot: 2 },
			{ label: "S1", x: 4, y: 3, group: "Starter", slot: 4 },
		];
		const scene = scatterChart(points, plain, env);
		const fills = of(scene, "dot", "circle").map((d) => [d.key, d.fill]);
		expect(Object.fromEntries(fills)).toEqual({
			T1: "#7c3aed",
			T2: "#7c3aed",
			T3: "#7c3aed",
			S1: "--dd-series-5",
		});
		expect(of(scene, "legend", "circle").map((d) => d.fill)).toEqual(["#7c3aed", "--dd-series-5"]);
	});

	it("caps no size: one huge value is drawn largest and the rest in proportion to it, the smallest sharing the least radius", () => {
		const some = radii(scatterChart(withOutlier(60), bySize, env));
		const vast = radii(scatterChart(withOutlier(60_000), bySize, env));
		expect(vast.Huge).toBe(some.Huge);
		expect(Number(vast.A19)).toBeLessThan(Number(some.A19));
		expect(vast.A19).toBe(vast.A0);
	});

	it.each([
		["a short chart cannot tell sizes apart, so draws none and claims none", 100, env.width, false],
		["a tall chart draws and names its sizes", 400, env.width, true],
		["a chart too narrow for its plot is its header alone, and claims no sizes", 400, 60, false],
	])("%s", (_name, height, width, shown) => {
		const scene = scatterChart(withOutlier(500), bySize, { ...env, height, width });
		expect(scene.summary.includes("sized by Tickets")).toBe(shown);
		expect(widths(scene) > 1).toBe(shown);
		expect(stopsOf(scene).some((stop) => stop.items.some((i) => i.key === "size"))).toBe(shown);
	});

	it("draws a size of zero smaller than a point with no size, counts the points with none, and tells a pointer no size for them", () => {
		const points: ScatterPoint<Value>[] = [
			{ label: "None", x: 1, y: 10, size: null },
			{ label: "Unsent", x: 2, y: 30 },
			{ label: "Zero", x: 3, y: 20, size: 0 },
			{ label: "Many", x: 4, y: 40, size: 90 },
		];
		const scene = scatterChart(points, bySize, { ...env, height: 400 });
		expect(radii(scene).Zero).toBeLessThan(Number(radii(scene).None));
		expect(scene.summary).toBe(
			"Scatter of Revenue against Seats, 4 points, sized by Tickets. No clear link between Seats and Revenue in these 4 points. Drawn hollow, no Tickets: 2 points.",
		);
		const stop = first(stopsOf(scene).filter((s) => s.key === "None"));
		expect(stop.items.map((i) => i.key)).toEqual(["x", "y"]);
	});

	it("draws a size below zero hollow as one with none, and says it below zero with its value", () => {
		const points: ScatterPoint<Value>[] = [
			{ label: "Refunded", x: 1, y: 10, size: -5 },
			{ label: "None", x: 2, y: 30, size: null },
			{ label: "Many", x: 4, y: 40, size: 90 },
		];
		const scene = scatterChart(points, bySize, { ...env, height: 400 });
		const fills = Object.fromEntries(of(scene, "dot", "circle").map((d) => [d.key, d.fill]));
		expect(fills).toMatchObject({ Refunded: "--dd-surface", None: "--dd-surface" });
		expect(radii(scene).Refunded).toBe(radii(scene).None);
		expect(scene.summary).toBe(
			"Scatter of Revenue against Seats, 3 points, sized by Tickets. No clear link between Seats and Revenue in these 3 points. Drawn hollow, no Tickets: 1 point. Drawn hollow, Tickets below zero: Refunded, −5.",
		);
		expect(first(stopsOf(scene).filter((s) => s.key === "Refunded")).items.at(-1)).toMatchObject({
			key: "size",
			value: "−5",
			aside: "below zero, not drawn",
		});
	});

	it("draws the largest dots first, so small ones stay on top", () => {
		const drawn = of(scatterChart(withOutlier(500), bySize, env), "dot", "circle").map((d) => d.r);
		expect(drawn).toEqual(drawn.toSorted((a, b) => b - a));
	});

	it("says which way the measures move when the points carry it", () => {
		expect(scatterChart(rising(12), plain, env).summary).toContain(
			"Revenue tends to rise with Seats.",
		);
	});

	it("says no direction when there is none, and that the points show no clear link", () => {
		const { summary } = scatterChart(FLAT, plain, env);
		expect(summary).not.toContain("tends to");
		expect(summary).toContain("No clear link between Seats and Revenue in these 8 points.");
	});

	it("counts the points it was given, and says plainly how many had a value missing", () => {
		const points = [
			{ label: "A", x: 1, y: 2 },
			{ label: "B", x: 3, y: null },
			{ label: "C", x: 5, y: 4 },
		];
		expect(scatterChart(points, plain, env).summary).toBe(
			"Scatter of Revenue against Seats, 3 points. No clear link between Seats and Revenue in these 2 points. No value: 1 point.",
		);
	});

	it("draws nothing for a reference whose value is not a number", () => {
		const references = { y: [{ value: Number.NaN, label: "Goal" }] };
		expect(count(scatterChart(rising(6), { ...plain, references }, env), "reference")).toBe(0);
	});

	it("draws a zero line on each axis that crosses zero, upright for the one along the bottom", () => {
		const across = [-5, -1, 3, 8].map((v, i) => ({ label: `Z${String(i)}`, x: v, y: -v * 100 }));
		const zeros = of(scatterChart(across, plain, env), "zero", "line");
		expect(zeros.map((z) => z.x1 === z.x2)).toEqual([false, true]);
	});

	it("tells a pointer the dot's name, both values, and its size, each keyed by what it is of", () => {
		const scene = scatterChart([{ label: "Kite", x: 86, y: 1650, size: 96 }], bySize, env);
		const stop = first(stopsOf(scene));
		expect(stop).toMatchObject({ key: "Kite", title: "Kite" });
		expect(stop.items.map((i) => `${i.key}: ${i.label} ${i.value}`)).toEqual([
			"x: Seats 86",
			"y: Revenue $1,650",
			"size: Tickets 96",
		]);
	});

	it("rings the whole of a large dot when a pointer finds it", () => {
		const scene = scatterChart(withOutlier(500), bySize, { ...env, height: 400 });
		const huge = first(stopsOf(scene).filter((stop) => stop.key === "Huge"));
		const dot = first(of(scene, "dot", "circle").filter((d) => d.key === "Huge"));
		expect(huge.items.map((i) => i.r)).toEqual([dot.r, dot.r, dot.r]);
	});
});
