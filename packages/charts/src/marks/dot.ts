import type { Paint, Part, SceneNode } from "../scene/types";
import { MARK, SURFACE } from "../theme";

// A dot is a value's place. Filled, it wears a ring of the surface colour, so it reads apart
// from a line under it and from a dot beside it; hollow, it is a value that is not final or not
// now (a period still running, where a thing was before), and its ring is its own colour.

export type Dot = {
	x: number;
	y: number;
	r: number;
	color: Paint;
	hollow?: boolean;
	part: Part;
	key?: string;
	opacity?: number;
};

/**
 * How far a dot reaches from its centre: its radius and the half of its stroke that lies
 * outside it (its surface ring, or its own stroke when it is hollow). The room any kind keeps
 * for a dot.
 */
export const dotReach = (r: number, hollow = false) => r + (hollow ? MARK.hollow : MARK.ring) / 2;

/**
 * How far a dot reaches when it may be filled or hollow: the wider of its two strokes. The room
 * a kind keeps for dots that may be either.
 */
export const widestReach = (r: number) => Math.max(dotReach(r), dotReach(r, true));

/** A dot at a place. */
export function dot(at: Dot): SceneNode {
	const hollow = at.hollow === true;
	return {
		kind: "circle",
		part: at.part,
		...(at.key === undefined ? {} : { key: at.key }),
		cx: at.x,
		cy: at.y,
		r: at.r,
		fill: hollow ? SURFACE : at.color,
		stroke: hollow ? at.color : SURFACE,
		strokeWidth: hollow ? MARK.hollow : MARK.ring,
		...(at.opacity === undefined ? {} : { opacity: at.opacity }),
	};
}
