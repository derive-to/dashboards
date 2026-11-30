import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { type Reference, renderSvg, type ScatterCorners, type Scene } from "../src/index";
import {
	CORNER_NAMES,
	cornered,
	drawMore,
	goodAddress,
	type More,
	nodesOf,
	type Plain,
	plainOf,
	settledMore,
} from "./scatter-more-cases";
import { outsideOf, stopsOf, textBounds } from "./scene";
import { type Drawn, sceneLaws } from "./scene-laws";

/**
 * A scatter with named corners and points drawn as pictures keeps every law of a chart, and
 * these of its own, for any points, levels and corners (`scatter-more-cases.ts`): with exactly
 * one level on each axis the summary counts the points in each named corner as the points and
 * the two levels say, and with any other levels counts none; every picture is drawn over a dot
 * of its point's colour, a hair wider than the picture, at its middle and before it; no picture
 * is drawn, nor written, from an address that does not start https: or data:image/; pictures
 * are drawn only for eighty points or fewer and no size measure; and a corner's word lies inside
 * the plot.
 */

/** The most points drawn as pictures: the laws' own. */
const PICTURES = 80;

/** The box a scene with no plot is held to: nothing lies inside it. */
const NO_PLOT = { x: 0, y: 0, width: 0, height: 0 };

/** The one level on an axis, when it has exactly one. */
const oneOf = (levels: readonly Reference[] | undefined) =>
	levels?.length === 1 ? levels[0]?.value : undefined;

/** Which corner each point is in, by the two levels: none on a line. */
function cornerOf(p: Plain, x: number, y: number): keyof ScatterCorners | undefined {
	if (p.x === x || p.y === y) return undefined;
	if (p.y > y) return p.x < x ? "topLeft" : "topRight";
	return p.x < x ? "bottomLeft" : "bottomRight";
}

/** How many points the summary says a corner of this name holds; none when it says nothing of it. */
function countSaid(summary: string, name: string): number | undefined {
	const found = new RegExp(`([\\d,]+)(?: of [\\d,]+ (?:is|are))? in ${name}\\b`, "u").exec(summary);
	return found === null ? undefined : Number((found[1] ?? "").replaceAll(",", ""));
}

/** The picture marks of a scene, each with every node drawn before it. */
const picturesOf = (scene: Scene) => {
	const nodes = nodesOf(scene);
	return nodes.flatMap((node, at) =>
		node.kind === "image" ? [{ node, before: nodes.slice(0, at) }] : [],
	);
};

/** Whether a scatter is given points enough or a size measure, either of which rules pictures out. */
const ruledOut = (more: More) =>
	more.options.size !== undefined || plainOf(more.points).length > PICTURES;

describe("a scatter with corners and pictures", () => {
	sceneLaws(
		cornered.map(
			(more): Drawn => ({
				env: more.env,
				draw: () => drawMore(more),
				settled: () => drawMore(settledMore(more)),
				some: plainOf(more.points).length > 0,
				valuesUnder: true,
			}),
		),
	);

	it("counts the points in each named corner by the two levels, and none without exactly one on each axis", () => {
		fc.assert(
			fc.property(cornered, (more) => {
				const { summary } = drawMore(more);
				const x = oneOf(more.options.references?.x);
				const y = oneOf(more.options.references?.y);
				const plain = plainOf(more.points);
				for (const corner of ["topLeft", "topRight", "bottomLeft", "bottomRight"] as const) {
					const name = more.options.corners?.[corner];
					if (name === undefined) continue;
					const owed =
						x === undefined || y === undefined || plain.length === 0
							? undefined
							: plain.filter((p) => cornerOf(p, x, y) === corner).length;
					expect(countSaid(summary, name)).toBe(owed);
				}
			}),
		);
	});

	it("draws every picture over a dot of its point's colour, a hair wider, at its middle and before it", () => {
		fc.assert(
			fc.property(cornered, (more) => {
				const scene = drawMore(more);
				const colours = new Map(stopsOf(scene).map((stop) => [stop.key, stop.items[0]?.color]));
				for (const { node, before } of picturesOf(scene)) {
					const middle = { x: node.x + node.width / 2, y: node.y + node.height / 2 };
					const under = before.find(
						(one) =>
							one.kind === "circle" &&
							one.key === node.key &&
							Math.abs(one.cx - middle.x) < 0.01 &&
							Math.abs(one.cy - middle.y) < 0.01,
					);
					expect(under?.kind).toBe("circle");
					if (under?.kind !== "circle") continue;
					expect(under.r).toBeGreaterThan(node.round ?? node.width / 2);
					expect(under.fill).toBe(colours.get(node.key ?? ""));
				}
			}),
		);
	});

	it("never draws or writes a picture from an address that is not https: or data:image/", () => {
		fc.assert(
			fc.property(cornered, (more) => {
				const scene = drawMore(more);
				for (const { node } of picturesOf(scene)) expect(goodAddress(node.href)).toBe(true);
				const written = [...renderSvg(scene).matchAll(/<image[^>]* href="([^"]*)"/gu)];
				for (const [, href] of written) expect(goodAddress(href ?? "")).toBe(true);
			}),
		);
	});

	it("draws pictures only for eighty points or fewer and no size measure", () => {
		fc.assert(
			fc.property(cornered, (more) => {
				if (!ruledOut(more)) return;
				expect(picturesOf(drawMore(more))).toEqual([]);
			}),
		);
	});

	it("writes a corner's word inside the plot", () => {
		fc.assert(
			fc.property(cornered, (more) => {
				const scene = drawMore(more);
				const names: readonly string[] = CORNER_NAMES;
				for (const node of nodesOf(scene)) {
					if (node.kind !== "text" || !names.includes(node.full ?? node.text)) continue;
					const box = textBounds(node, more.env.measure);
					expect(outsideOf(box, scene.plot ?? NO_PLOT, 0.5)).toBe(false);
				}
			}),
		);
	});
});
