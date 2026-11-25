import { quantileSorted } from "d3-array";

// How a dot shows a size: its area in proportion to it, between a least and a most radius. A
// scatter and a swarm both size their dots by this one rule, so a reader who learns one reads
// the other alike. The size at which a dot is as large as it may be (the cap) is worked out
// once a chart, from all its sizes; a chart that tries its dots at several largest radii scales
// each by that one cap.

/** Sizes above this share of all sizes are drawn as large as the largest allowed. */
const CAP = 0.95;
/**
 * From this many sizes on, the cap is their 95th percentile, which then lies at or below the
 * second largest; of fewer, it would lie between the second largest and the largest, so one huge
 * value would shrink the rest, and the cap is found by stepping down from the largest.
 */
const MANY = 21;
/** How many times the next size below it a size may be and still be drawn in proportion, of fewer than `MANY`. */
const STEP = 4;

/**
 * Of fewer than 21 sizes, the cap: walking down from the largest, a size more than four times the
 * next below it is capped, and the cap is the first that is not; when none is, the largest, and
 * every dot is in proportion. Tiers of a plan's price stay apart, and one huge value is capped.
 * A size at zero has no area to step from, so the walk ends at the least above zero.
 */
function inStep(sorted: readonly number[]): number {
	const above = sorted.filter((size) => size > 0);
	return above.findLast((size, i) => i === 0 || size <= STEP * (above[i - 1] ?? size)) ?? 0;
}

/**
 * The size at which a dot is as large as it may be, so one huge value does not shrink every
 * other dot: of 21 sizes or more, their 95th percentile; of fewer, the largest that is no more
 * than four times the next below it (`inStep`). One for sizes that are all zero or none.
 */
export function sizeCap(sizes: readonly number[]): number {
	const sorted = sizes.map((size) => Math.max(0, size)).toSorted((a, b) => a - b);
	const cap = sorted.length >= MANY ? (quantileSorted(sorted, CAP) ?? 0) : inStep(sorted);
	return cap > 0 ? cap : 1;
}

/**
 * Each size's radius: the area in proportion to the size, the most radius at the cap
 * (`sizeCap`) and past it. A size whose area would be less than the least radius's is drawn at
 * the least, so no dot is too small to see or for a pointer to find.
 */
export function sizedRadii(
	cap: number,
	radius: { least: number; most: number },
): (size: number) => number {
	return (size) => {
		const share = Math.min(1, Math.max(0, size) / cap);
		return Math.max(radius.least, radius.most * Math.sqrt(share));
	};
}
