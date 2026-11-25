import { describe, expect, it } from "vitest";
import {
	type Box,
	barChart,
	flowChart,
	type HoverStop,
	heldNodes,
	INK,
	lineChart,
	litNodes,
	measure,
	partsChart,
	type SceneNode,
	SURFACE,
	scatterChart,
	treemapChart,
} from "../src/index";
import { env, first, of, stopsOf, table, usd } from "./helpers";

// What lights when a pointer finds a stop, one case for each kind of stop: a row's band, a
// value along a line, and a value drawn as a dot of its own.

const seats = measure("Seats", { whole: true });

/** A box a stop is sure to carry; a test that finds none fails here. */
function sure(box: Box | undefined): Box {
	if (box === undefined) throw new Error("The stop carries no such box.");
	return box;
}

/** A node's stroke: none for a text. */
const strokeOf = (node: SceneNode) => ("stroke" in node ? node.stroke : undefined);

/** Whether a lit node is no box, or one that reaches past the mark its stop stands for. */
function past(node: SceneNode, stop: HoverStop): boolean {
	const mark = stop.mark;
	if (node.kind !== "rect" || mark === undefined) return true;
	const ends = { right: node.x + node.width, bottom: node.y + node.height };
	return (
		node.x < mark.x ||
		node.y < mark.y ||
		ends.right > mark.x + mark.width ||
		ends.bottom > mark.y + mark.height
	);
}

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

	it.each([
		[
			"a treemap's cell",
			() =>
				treemapChart(
					[
						{ label: "A", value: 30 },
						{ label: "B", value: 20 },
						{ label: "C", value: 10 },
					],
					{ measure: seats },
					env,
				),
		],
		[
			"a parts chart's segment",
			() =>
				partsChart(
					[
						{ label: "A", value: 60 },
						{ label: "B", value: 40 },
					],
					{ measure: seats },
					env,
				),
		],
	])(
		"is a ring of ink just inside the edge of %s, the surface inside it, every stop",
		(_case, draw) => {
			const scene = draw();
			const own = stopsOf(scene).filter((stop) => stop.mark !== undefined);
			expect(own.length).toBeGreaterThan(0);
			expect(
				own.map((stop) => litNodes(scene, stop).map((node) => [node.kind, strokeOf(node)])),
			).toEqual(
				own.map(() => [
					["rect", INK],
					["rect", SURFACE],
				]),
			);
			expect(
				own.flatMap((stop) => litNodes(scene, stop).filter((node) => past(node, stop))),
			).toEqual([]);
		},
	);

	it("is a ring of ink just outside a flow's node, too thin to ring inside and keep its colour, round its bar and not its label", () => {
		const scene = flowChart({ links: [{ from: "a", to: "b", value: 3 }] }, { measure: seats }, env);
		const node = first(stopsOf(scene));
		const mark = sure(node.mark);
		expect(litNodes(scene, node)).toMatchObject([
			{ kind: "rect", stroke: INK, x: mark.x - 1, width: mark.width + 2 },
		]);
	});

	it("is a ring of ink just outside a segment too thin to ring inside, though its band is wider to be found", () => {
		const rows = [
			{ label: "A", value: 1000 },
			{ label: "B", value: 1 },
		];
		const scene = partsChart(rows, { measure: seats }, env);
		const thin = first(stopsOf(scene).filter((stop) => stop.key === "B"));
		const mark = sure(thin.mark);
		expect(mark.width).toBeLessThan(sure(thin.band).width);
		expect(litNodes(scene, thin)).toMatchObject([
			{
				kind: "rect",
				stroke: INK,
				strokeWidth: 2,
				x: mark.x - 1,
				y: mark.y - 1,
				width: mark.width + 2,
				height: mark.height + 2,
			},
		]);
	});

	it("is a ring of ink along a flow's ribbon, on a wider one of the surface", () => {
		const scene = flowChart({ links: [{ from: "a", to: "b", value: 3 }] }, { measure: seats }, env);
		const ribbon = first(stopsOf(scene).filter((stop) => stop.outline !== undefined));
		expect(litNodes(scene, ribbon)).toMatchObject([
			{ kind: "path", stroke: SURFACE, strokeWidth: 6 },
			{ kind: "path", stroke: INK, strokeWidth: 2 },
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
