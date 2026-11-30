import type { Env } from "../data/types";
import { roomy } from "../layout/frame";
import type { RingPiece } from "../marks/ring";
import type { Box } from "../scene/types";
import { MARK } from "../theme";

// Where a progress ring goes: all of its box is its room, with none kept for a header, an axis
// or a number. The ring is as wide as the box's shorter side, in its middle. Its arc starts at
// twelve o'clock and turns clockwise by the share of the goal reached, whole at or past the
// goal. Under the goal it is never drawn closed, and with any value it is never drawn as nothing.

/**
 * How thick the ring is, as a share of its radius: three tenths, heavy enough to read beside a
 * number at the size of a line of text, with a hole wide enough to tell it from a dot.
 */
const THICK = 0.3;

export type ProgressLayout = {
	/** The ring's own square. */
	plot: Box;
	/** The whole ring, which the track fills. */
	ring: RingPiece;
	/** How much of a turn the arc takes, from none to one. */
	turn: number;
};

/**
 * How much of a turn a share of the goal is drawn as, on a ring of a radius: the share itself,
 * held to a whole turn. A share under the whole stops the gap that parts two fills short of it,
 * so only a goal reached closes the ring; a share above none is the least a mark is drawn at.
 */
function turnOf(share: number, outer: number): number {
	if (share >= 1) return 1;
	if (!(share > 0)) return 0;
	const round = 2 * Math.PI * outer;
	return Math.max(MARK.least / round, Math.min(share, 1 - MARK.parting / round));
}

/** Where the ring goes; nothing in a box under the least a plot may be. */
export function layoutOf(share: number, env: Env): ProgressLayout | undefined {
	const box = { x: 0, y: 0, width: env.width, height: env.height };
	if (!roomy(box)) return undefined;
	const side = Math.min(env.width, env.height);
	const outer = side / 2;
	const plot = { x: (env.width - side) / 2, y: (env.height - side) / 2, width: side, height: side };
	const ring = {
		cx: env.width / 2,
		cy: env.height / 2,
		inner: outer * (1 - THICK),
		outer,
		from: 0,
		to: 2 * Math.PI,
	};
	return { plot, ring, turn: turnOf(share, outer) };
}
