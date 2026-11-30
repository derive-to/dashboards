import type { Box } from "../scene/types";
import type { Named } from "./ring-names";

// A ring's plot: the box of its rings and its names together. A ring is read one thing at a
// time, and the veil that fades the rest covers the plot: with the names inside it, every name
// but those of the marks read fades back too, the same way wherever round the ring it stands.
// Down, it is the band its names were set in, which turns on its width alone, so a taller room
// draws the same plot.

/** A ring's middle and its outer radius. */
type Round = { cx: number; cy: number; outer: number };

/** The box of some rings and names: across, from the leftmost to the rightmost; down, a band. */
export function boxAround(
	rings: readonly Round[],
	names: readonly Named[],
	band: { top: number; tall: number },
): Box {
	const lefts = [...rings.map((ring) => ring.cx - ring.outer), ...names.map((name) => name.box.x)];
	const rights = [
		...rings.map((ring) => ring.cx + ring.outer),
		...names.map((name) => name.box.x + name.box.width),
	];
	const left = Math.min(...lefts);
	return { x: left, y: band.top, width: Math.max(...rights) - left, height: band.tall };
}
