import { describe, expect, it } from "vitest";
import {
	barChart,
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
