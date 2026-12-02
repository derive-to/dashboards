import { describe, expect, it } from "vitest";
import { flat } from "../laws/scene";
import {
	ChartInputError,
	type GroupNode,
	INK,
	measure,
	type ScatterPoint,
	type Scene,
	type SceneNode,
	SURFACE,
	scatterChart,
	type Value,
} from "../src/index";
import { apart, env, of, sized, stopsOf, texts } from "./helpers";

// One case for each rule of a scatter in small panels that a law over all data cannot say: which
// panels there are and in what order, what is written over each, which write the axes' numbers,
// what the summary and the line under the chart say, the height it asks for, and what it does
// with more panels than it has room for.

const seats = measure("Seats", { whole: true });
const revenue = measure("Revenue", { currency: "USD" });
const plain = { x: seats, y: revenue, panels: true };

/** Some points of a group on a line of its own slope. */
const group = (name: string | undefined, length: number, slope: number): ScatterPoint<Value>[] =>
	Array.from({ length }, (_v, i) => ({
		label: `${name ?? "N"}${String(i)}`,
		x: i * 10,
		y: 100 + slope * i,
		...(name === undefined ? {} : { group: name }),
	}));

const THREE = [...group("Starter", 12, 5), ...group("Team", 14, -3), ...group("Scale", 6, 2)];
const WITH_LOOSE = [
	...group("Starter", 12, 5),
	...group(undefined, 11, 1),
	...group("Team", 14, -3),
];
const SIX = ["Starter", "Team", "Scale", "Growth", "Agency", "Public"].flatMap((name, i) =>
	group(name, 10 + i, i - 2),
);

const panels = (scene: Scene) => of(scene, "series", "group");

/** A panel's nodes of one part and kind. */
const inside = <K extends SceneNode["kind"]>(panel: GroupNode, part: string, kind: K) =>
	flat(panel.children).filter(
		(n): n is Extract<SceneNode, { kind: K }> => n.part === part && n.kind === kind,
	);

/** What is written over a panel: its name, and what stands beside it. */
const heads = (scene: Scene) =>
	panels(scene).map((panel) => [
		inside(panel, "name", "text")
			.filter((t) => t.key === panel.key)
			.map((t) => t.text)
			.join(),
		inside(panel, "size", "text")
			.map((t) => t.text)
			.join(),
	]);

/** The numbers a panel writes beside its plot, and under it. */
/** The group a point's dot belongs to, read off its key: its name less the number after it. */
const groupOfDot = (d: { key?: string }) => (d.key ?? "").replace(/\d+$/u, "");

/** A panel's plot, across by down, read off its first level and first upright hairline. */
function plotSize(panel: GroupNode): string {
	const lines = inside(panel, "grid", "line");
	const level = lines.find((l) => l.y1 === l.y2);
	const upright = lines.find((l) => l.x1 === l.x2);
	return `${String((level?.x2 ?? 0) - (level?.x1 ?? 0))} by ${String((upright?.y2 ?? 0) - (upright?.y1 ?? 0))}`;
}

/** Whether a panel writes numbers beside its plot, and under it. */
const writes = (panel: GroupNode) => {
	const n = numbers(panel);
	return [n.beside > 0, n.under > 0];
};

/** The height a scene asks for, to the pixel above. */
const askedOf = (scene: Scene) => Math.ceil(scene.natural ?? 0);

const numbers = (panel: GroupNode) => {
	const ticks = inside(panel, "tick", "text");
	return {
		beside: ticks.filter((t) => t.anchor === "end").length,
		under: ticks.filter((t) => t.anchor !== "end").length,
	};
};

const wide = sized(900, 420);

describe("a scatter in panels", () => {
	it("draws a panel for each group in the order given, the points in no group last", () => {
		expect(heads(scatterChart(WITH_LOOSE, plain, wide))).toEqual([
			["Starter", "12 points"],
			["Team", "14 points"],
			["No group", "11 points"],
		]);
	});

	it("puts each point's dot in its own group's panel", () => {
		const scene = scatterChart(THREE, plain, wide);
		const held = panels(scene).map((panel) => [
			panel.key,
			new Set(inside(panel, "dot", "circle").map((d) => groupOfDot(d))),
		]);
		expect(held).toEqual([
			["Starter", new Set(["Starter"])],
			["Team", new Set(["Team"])],
			["Scale", new Set(["Scale"])],
		]);
	});

	it("writes y's numbers in the left column alone, and x's under the lowest panels alone", () => {
		// Six panels in three columns: two rows.
		const scene = scatterChart(SIX, { ...plain, title: "Six plans" }, sized(700, 420));
		const written = panels(scene).map((panel) => writes(panel));
		expect(written.map(([beside]) => beside)).toEqual([true, false, false, true, false, false]);
		expect(written.map(([, under]) => under)).toEqual([false, false, false, true, true, true]);
	});

	it("draws every panel's plot one size", () => {
		const scene = scatterChart(SIX, plain, sized(700, 420));
		const sizes = panels(scene).map((panel) => plotSize(panel));
		expect(new Set(sizes).size).toBe(1);
	});

	it("draws every dot in the chart's one colour and no legend: the panels are named", () => {
		const scene = scatterChart(THREE, { ...plain, slot: 2 }, wide);
		expect(new Set(of(scene, "dot", "circle").map((d) => d.fill))).toEqual(
			new Set(["--dd-series-3"]),
		);
		expect(texts(scene, "legend")).toEqual([]);
	});

	it("says how many panels, and no strongest or weakest", () => {
		const { summary } = scatterChart(THREE, { ...plain, fit: "line" }, wide);
		expect(summary).toBe(
			"Scatter of Revenue against Seats, 32 points, in 3 panels. No clear link between Seats and Revenue in these 32 points.",
		);
	});

	it("gives each panel its own line in ink, with its r beside its name, and none to a panel under ten points", () => {
		const scene = scatterChart(THREE, { ...plain, fit: "line" }, wide);
		expect(heads(scene)).toEqual([
			["Starter", "12 points, r = 1.00"],
			["Team", "14 points, r = −1.00"],
			["Scale", "6 points"],
		]);
		const lines = panels(scene).map((panel) =>
			inside(panel, "line", "path")
				.filter((p) => p.stroke !== SURFACE)
				.map((p) => p.stroke),
		);
		expect(lines).toEqual([[INK], [INK], []]);
		expect(scene.footnote).toContain("Starter (12 points) · Revenue generally rises with Seats");
		expect(scene.footnote).toContain("Team (14 points) · Revenue generally falls as Seats rises");
		expect(scene.footnote).toContain("No line for Scale: fewer than 10 points");
	});

	it("writes no r for a smooth fit", () => {
		const many = [...group("Starter", 60, 5), ...group("Team", 55, -3)];
		const scene = scatterChart(many, { ...plain, fit: "smooth" }, wide);
		expect(heads(scene)).toEqual([
			["Starter", "60 points"],
			["Team", "55 points"],
		]);
		expect(scene.footnote).toContain("A smooth fit runs through each panel's points");
		expect(scene.footnote?.split(". ")[0]).toBe(scene.summary.split(". ")[1]?.replace(/\.$/u, ""));
	});

	it("asks for the height its panels need, the same at any height", () => {
		const asked = scatterChart(SIX, plain, sized(700, 420)).natural;
		expect(asked).toBeGreaterThan(200);
		expect(scatterChart(SIX, plain, sized(700, 900)).natural).toBe(asked);
		expect(scatterChart(SIX, plain, sized(700, 120)).natural).toBe(asked);
	});

	it("answers with its header and that height alone when asked only how tall it is", () => {
		const scene = scatterChart(
			SIX,
			{ ...plain, title: "Six plans" },
			{ ...sized(700, 420), sizing: true },
		);
		expect(scene.natural).toBe(
			scatterChart(SIX, { ...plain, title: "Six plans" }, sized(700, 420)).natural,
		);
		expect(panels(scene)).toEqual([]);
		expect(scene.summary).toBe("");
	});

	it("draws every panel at the height it asks for", () => {
		const first = scatterChart(SIX, plain, sized(700, 200));
		const scene = scatterChart(SIX, plain, sized(700, askedOf(first)));
		expect(panels(scene)).toHaveLength(6);
		expect(scene.left).toBeUndefined();
	});

	it("draws the panels of the most points when not all fit, names the rest, and says how many are shown", () => {
		const scene = scatterChart(SIX, plain, sized(700, 190));
		const drawn = panels(scene).map((panel) => panel.key);
		expect(drawn).toEqual(["Growth", "Agency", "Public"]);
		expect(scene.left).toEqual([
			{ key: "Starter", label: "Starter" },
			{ key: "Team", label: "Team" },
			{ key: "Scale", label: "Scale" },
		]);
		expect(texts(scene, "more")).toEqual([
			`Not shown: ${apart("Starter")}, ${apart("Team")}, ${apart("Scale")}`,
		]);
		expect(scene.summary).toContain("75 points, in 6 panels, 3 shown.");
	});

	it("says the panel a dot is in beside its name, to a pointer", () => {
		const scene = scatterChart(THREE, plain, wide);
		const notes = new Map(stopsOf(scene).map((stop) => [stop.key, stop.note]));
		expect([notes.get("Starter0"), notes.get("Team3"), notes.get("Scale5")]).toEqual([
			"Starter",
			"Team",
			"Scale",
		]);
		expect(stopsOf(scene)).toHaveLength(THREE.length);
	});

	it("is one plot when no point has a group: there is nothing to part", () => {
		const scene = scatterChart(group(undefined, 12, 3), plain, wide);
		expect(panels(scene)).toEqual([]);
		expect(scene.natural).toBeUndefined();
		expect(scene.summary).not.toContain("panel");
	});

	it("names the two axes once, over the panels and under them", () => {
		const scene = scatterChart(SIX, plain, sized(700, 420));
		expect(texts(scene, "axis-name")).toEqual(["Revenue", "Seats"]);
	});

	it("is its header alone in no room, and still says its panels", () => {
		const scene = scatterChart(THREE, { ...plain, title: "Plans" }, sized(140, 90));
		expect(panels(scene)).toEqual([]);
		expect(scene.summary).toContain("32 points, in 3 panels.");
	});

	it("refuses panels that is not true or false, at its path", () => {
		const draw = () => scatterChart(THREE, { ...plain, panels: "yes" } as never, env);
		expect(draw).toThrow(ChartInputError);
		expect(draw).toThrow(expect.objectContaining({ field: "panels" }));
	});
});
