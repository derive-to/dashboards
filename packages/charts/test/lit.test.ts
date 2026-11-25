import { describe, expect, it } from "vitest";
import {
	barChart,
	columnChart,
	gridChart,
	type HoverStop,
	heldNodes,
	lineChart,
	litNodes,
	measure,
	pairKey,
	type Scene,
	type SceneNode,
	SURFACE,
	scatterChart,
} from "../src/index";
import { MARK } from "../src/theme";
import { env, first, of, stopsOf, table, usd } from "./helpers";

// What lights when a pointer finds a stop, one case for each kind of stop: a row's band, a
// value along a line, and a value drawn as a dot of its own.

const seats = measure("Seats", { whole: true });

/** The circles among some nodes. */
const circles = (nodes: readonly SceneNode[]) =>
	nodes.flatMap((node) => (node.kind === "circle" ? [node] : []));

describe("a lit stop", () => {
	it("is a soft box over a row's band", () => {
		const scene = barChart([{ label: "A", value: 3 }], { measure: usd }, env);
		expect(litNodes(scene, first(stopsOf(scene)))).toMatchObject([{ kind: "rect", part: "guide" }]);
	});

	it("is a hairline and a ringed dot on a value along a line, which has no dot of its own", () => {
		const scene = lineChart(table([[10, 20, 30]]), {}, env);
		const lit = litNodes(scene, first(stopsOf(scene)));
		expect(lit.map((node) => [node.kind, node.part])).toEqual([
			["line", "guide"],
			["circle", "dot"],
		]);
	});

	it("is a ring round a dot, and the dot once over it, whatever number of values the dot holds", () => {
		const points = [{ label: "A", x: 1, y: 2, size: 5 }];
		const scene = scatterChart(points, { x: seats, y: usd, size: seats }, env);
		const stop = first(stopsOf(scene));
		const dot = first(of(scene, "dot", "circle"));
		expect(stop.items.length).toBeGreaterThan(1);
		const lit = circles(litNodes(scene, stop));
		expect(lit).toMatchObject([
			{ part: "guide", fill: SURFACE, cx: stop.x, cy: stop.y },
			{ part: "dot", r: dot.r, fill: dot.fill },
		]);
		expect(first(lit).r).toBeGreaterThan(dot.r + 2);
	});
});

/** A path's own writing; nothing for a node that is not one. */
const written = (node: SceneNode) => (node.kind === "path" ? node.d : "");

/** The numbers a path is written with, in order. */
const numbers = (d: string) => (d.match(/-?\d+(?:\.\d+)?/gu) ?? []).map(Number);

/** Where a stop's band ends across the picture; nowhere for a stop with none. */
const bandEnd = (stop: HoverStop) => (stop.band === undefined ? 0 : stop.band.x + stop.band.width);

/** Whether a bar's box overlaps the rows a veil leaves clear (`from` to `to` down the plot). */
const inClear = (bar: { y: number; height: number }, clear: { from: number; to: number }) =>
	bar.y < clear.to && bar.y + bar.height > clear.from;

describe("a held stop", () => {
	const rows = [
		{ label: "A", value: 3 },
		{ label: "B", value: 2 },
		{ label: "C", value: 1 },
	];

	it("fades the plot back toward the surface and leaves its own band clear", () => {
		const scene = barChart(rows, { measure: usd }, env);
		const stop = first(stopsOf(scene).slice(1));
		const veil = first(heldNodes(scene, stop));
		expect(veil).toMatchObject({ kind: "path", part: "guide", fill: SURFACE });
		expect(veil.opacity).toBeGreaterThan(0);
		expect(veil.opacity).toBeLessThan(0.5);
		// M x y H right V bottom H x Z, the plot; then M x y V bottom H right V y Z, the band in it.
		const [px, py, right, bottom, , cx, cy, cBottom, cRight] = numbers(written(veil));
		const { plot } = scene;
		// Rows lie across the plot: the veil reaches as far as their bands, past a value at a bar's end.
		const reach = Math.max(plot.x + plot.width, bandEnd(stop));
		expect([px, py, right, bottom]).toEqual([plot.x, plot.y, reach, plot.y + plot.height]);
		expect(cx).toBe(plot.x);
		expect(cRight).toBe(reach);
		// Of the three bars, the held row's alone is in what is left clear.
		const clear = { from: Number(cy), to: Number(cBottom) };
		expect(of(scene, "bar", "rect").map((bar) => inClear(bar, clear))).toEqual([
			false,
			true,
			false,
		]);
	});

	it("fades nothing for a value along a line, which is lit by its own mark", () => {
		const scene = lineChart(table([[10, 20, 30]]), {}, env);
		expect(heldNodes(scene, first(stopsOf(scene)))).toEqual([]);
	});
});

/** A box as edges. */
type Edges = { left: number; top: number; right: number; bottom: number };

/** What a veil leaves clear inside the plot it fades: the second box its path is written with. */
function clearOf(veil: SceneNode): Edges {
	const [, , , , , left, top, bottom, right] = numbers(written(veil));
	return { left: Number(left), top: Number(top), right: Number(right), bottom: Number(bottom) };
}

/** The keys of the bars that lie, in any part, in a box: bars that only touch its edge do not. */
const barsIn = (scene: Scene, box: Edges) =>
	of(scene, "bar", "rect")
		.filter(
			(bar) =>
				bar.x < box.right - 1e-6 &&
				bar.x + bar.width > box.left + 1e-6 &&
				bar.y < box.bottom - 1e-6 &&
				bar.y + bar.height > box.top + 1e-6,
		)
		.map((bar) => bar.key);

describe("a held value at a stop that has several", () => {
	const two = [
		[10, 20, 30],
		[5, 15, 25],
	];

	it.each(["stacked", "grouped"] as const)(
		"leaves its own bar clear and no other, in %s columns",
		(arrange) => {
			const scene = columnChart(table(two), { arrange }, env);
			const stop = first(stopsOf(scene).slice(1));
			const item = first(stop.items.slice(1));
			const veil = first(heldNodes(scene, stop, [item]));
			expect(barsIn(scene, clearOf(veil))).toEqual([pairKey(item.key, stop.key)]);
		},
	);

	it("leaves the whole band clear when every value of the stop is held, and when none is named", () => {
		const scene = columnChart(table(two), { arrange: "stacked" }, env);
		const stop = first(stopsOf(scene).slice(1));
		const whole = heldNodes(scene, stop);
		expect(barsIn(scene, clearOf(first(whole)))).toHaveLength(2);
		expect(heldNodes(scene, stop, stop.items)).toEqual(whole);
		expect(heldNodes(scene, stop, [])).toEqual(whole);
	});

	it("leaves the whole band clear for a value that has no bar of its own", () => {
		const scene = columnChart(table(two), { arrange: "stacked" }, env);
		const stop = first(stopsOf(scene).slice(1));
		const stray = { ...first(stop.items), key: "no such series" };
		expect(heldNodes(scene, stop, [stray])).toEqual(heldNodes(scene, stop));
		// A scene handed over without its marks cannot say where a bar is.
		expect(heldNodes({ plot: scene.plot }, stop, [first(stop.items)])).toEqual(
			heldNodes(scene, stop),
		);
	});
});

/** A stop's band's corner; nowhere for a stop with no band. */
const cornerOf = (stop: HoverStop) => stop.band ?? { x: Number.NaN, y: Number.NaN };
/** A node that is there, as a list of one; none for one that is not. */
const known = (node: SceneNode | undefined) => (node === undefined ? [] : [node]);

describe("a held cell of a grid", () => {
	const grid = {
		rows: [{ label: "A" }, { label: "B" }],
		columns: [{ label: "1" }, { label: "2" }, { label: "3" }],
		values: [
			[1, 2, 3],
			[4, 5, 6],
		],
	};

	it("is drawn round, as well as left at full strength: one cell among many is found", () => {
		const scene = gridChart(grid, { measure: usd, best: false }, env);
		const stop = first(stopsOf(scene).slice(1));
		const [veil, round] = heldNodes(scene, stop);
		expect(veil).toMatchObject({ kind: "path", fill: SURFACE });
		expect(round).toMatchObject({ kind: "path", part: "guide", strokeWidth: 2 });
		expect(round).not.toHaveProperty("fill");
		// The line starts a pixel inside the cell's own corner, where its first turn ends.
		const corner = cornerOf(stop);
		expect(written(first([round].flatMap((node) => known(node))))).toMatch(
			new RegExp(`^M${String(corner.x + 1 + MARK.round)} ${String(corner.y + 1)}H`, "u"),
		);
	});

	it("a held row of bars is not: its band is left clear, and that is its mark", () => {
		const scene = barChart([{ label: "A", value: 3 }], { measure: usd }, env);
		expect(heldNodes(scene, first(stopsOf(scene)))).toHaveLength(1);
	});
});
