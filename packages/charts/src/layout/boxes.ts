import type { Box } from "../scene/types";

// Whether things touch, for a text that looks for a free place among others: a name beside a
// dot, a name on a reference line. Both ask `firstFree`, so "free" means one thing. (Labels
// along an axis are kept apart by `readable`, with the axes, or all fit or none by `spaced`,
// in the text layer.)

/** A dot: its centre and its radius. */
export type Circle = { x: number; y: number; r: number };

/** Whether a box is wholly inside another. */
const inside = (box: Box, bounds: Box) =>
	box.x >= bounds.x &&
	box.y >= bounds.y &&
	box.x + box.width <= bounds.x + bounds.width &&
	box.y + box.height <= bounds.y + bounds.height;

/** Whether two boxes share any area, with `pad` of room wanted between them. */
export const overlaps = (a: Box, b: Box, pad = 0) =>
	a.x < b.x + b.width + pad &&
	b.x < a.x + a.width + pad &&
	a.y < b.y + b.height + pad &&
	b.y < a.y + a.height + pad;

/** Whether a box covers any part of a circle: its nearest point is inside the circle. */
function covers(box: Box, circle: Circle): boolean {
	const dx = circle.x - Math.max(box.x, Math.min(circle.x, box.x + box.width));
	const dy = circle.y - Math.max(box.y, Math.min(circle.y, box.y + box.height));
	return dx * dx + dy * dy < circle.r * circle.r;
}

/**
 * Room kept between two texts placed near each other: two pixels, so their letters never touch
 * and a name still sits by its own mark.
 */
const APART = 2;

/** What a text being placed must keep clear of, and stay inside. */
export type Clear = { bounds: Box; taken: readonly Box[]; dots: readonly Circle[] };

/**
 * The first of some places a text may take that is inside the bounds, clear of every box
 * already taken and covering no dot; nothing when none is. Every text that looks for a place
 * (a name beside a dot, a name on a reference line) asks this, so "free" means one thing.
 */
export function firstFree<T>(
	spots: readonly T[],
	boxOf: (spot: T) => Box,
	clear: Clear,
): T | undefined {
	return spots.find((spot) => {
		const box = boxOf(spot);
		return (
			inside(box, clear.bounds) &&
			!clear.taken.some((other) => overlaps(box, other, APART)) &&
			!clear.dots.some((dot) => covers(box, dot))
		);
	});
}
