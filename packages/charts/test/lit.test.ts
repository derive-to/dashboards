import { describe, expect, it } from "vitest";
import {
	barChart,
	type HoverStop,
	heldNodes,
	lineChart,
	litNodes,
	measure,
	type SceneNode,
	SURFACE,
	scatterChart,
} from "../src/index";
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
