import type { Paint, Part, SceneNode } from "../scene/types";
import { MARK, SURFACE } from "../theme";

// A dot is a value's place. Filled, it wears a ring of the surface colour, so it reads apart
// from a line under it and from a dot beside it, and its colour ends inside that ring; hollow,
// it is a value that is not final or not now (a period still running, where a thing was before),
// or a handful of fewer points, and its ring is its own colour, drawn inside the same edge, so a
// ring never looks larger than a full dot of its radius. Its stroke is thinner on a small dot,
// so it keeps a hole as wide as the stroke and still reads as a ring.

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

/** Where a dot's colour ends: inside the surface ring of a filled dot, and so at a ring's outside. */
const colourEdge = (r: number) => Math.max(0, r - MARK.ring / 2);

/** How wide a ring's stroke is: the house's, or half its edge on a dot too small for that to leave a hole. */
const ringStroke = (r: number) => Math.min(MARK.hollow, colourEdge(r) / 2);

/**
 * How far a dot reaches from its centre: a filled dot, its radius and the half of its surface
 * ring that lies outside it; a hollow one, its colour's edge, which is a full dot's. The room
 * any kind keeps for a dot.
 */
export const dotReach = (r: number, hollow = false) => (hollow ? colourEdge(r) : r + MARK.ring / 2);

/**
 * The radius to give a hollow dot so its outer edge is at `edge`: a ring drawn around something
 * else (a lit dot) rather than standing for a value.
 */
export const ringAround = (edge: number) => edge + MARK.ring / 2;

/**
 * How far a dot reaches when it may be filled or hollow: the wider of its two strokes. The room
 * a kind keeps for dots that may be either.
 */
export const widestReach = (r: number) => Math.max(dotReach(r), dotReach(r, true));

/** A dot at a place. */
export function dot(at: Dot): SceneNode {
	const hollow = at.hollow === true;
	const stroke = hollow ? ringStroke(at.r) : MARK.ring;
	return {
		kind: "circle",
		part: at.part,
		...(at.key === undefined ? {} : { key: at.key }),
		cx: at.x,
		cy: at.y,
		// A ring's stroke runs inside its colour's edge, which is where a full dot's colour ends.
		r: hollow ? colourEdge(at.r) - stroke / 2 : at.r,
		fill: hollow ? SURFACE : at.color,
		stroke: hollow ? at.color : SURFACE,
		strokeWidth: stroke,
		...(at.opacity === undefined ? {} : { opacity: at.opacity }),
	};
}
