import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { dot, dotReach } from "../src/marks/dot";
import type { SceneNode } from "../src/scene/types";

/**
 * A dot, filled or hollow, at any radius a chart draws one at. A filled dot's colour ends
 * inside the ring of the surface that parts it from what is under it; a hollow dot (a ring) is
 * its own colour out to the outside of its stroke. The laws: a ring's outer edge is where a full
 * dot's colour ends at the same radius, so a mark of fewer points, or of a value not final, never
 * looks larger than a full one; a ring keeps a hole a reader can see, at least as wide as its
 * stroke; and the room a dot is said to reach is where its marks end.
 */

/** A circle's radius and the half of its stroke on either side of it. */
function circleOf(node: SceneNode): { r: number; half: number } {
	if (node.kind !== "circle") throw new Error("a dot is a circle");
	return { r: node.r, half: (node.strokeWidth ?? 0) / 2 };
}

/** The radii charts draw dots at: from a ring's width up to a bubble's. */
const radii = fc.double({ min: 1.5, max: 60, noNaN: true });

const at = { x: 0, y: 0, color: "--dd-series-1", part: "dot" as const };

describe("a dot", () => {
	it("draws a ring whose outer edge is where a full dot's colour ends at the same radius", () => {
		fc.assert(
			fc.property(radii, (r) => {
				const full = circleOf(dot({ ...at, r }));
				const ring = circleOf(dot({ ...at, r, hollow: true }));
				expect(ring.r + ring.half).toBeCloseTo(full.r - full.half, 9);
			}),
			{ examples: [[2.78]] },
		);
	});

	it("keeps a ring's hole at least as wide as its stroke", () => {
		fc.assert(
			fc.property(radii, (r) => {
				const ring = circleOf(dot({ ...at, r, hollow: true }));
				expect(ring.r - ring.half).toBeGreaterThanOrEqual(2 * ring.half - 1e-9);
			}),
		);
	});

	it("reaches as far as its marks, filled or hollow", () => {
		fc.assert(
			fc.property(radii, fc.boolean(), (r, hollow) => {
				const drawn = circleOf(dot({ ...at, r, hollow }));
				expect(dotReach(r, hollow)).toBeCloseTo(drawn.r + drawn.half, 9);
			}),
		);
	});
});
