import { quantileSorted } from "d3-array";

// How a dot shows a size: its area in proportion to it, between a least and a most radius. A
// scatter and a swarm both size their dots by this one rule, so a reader who learns one reads
// the other alike.

/** Sizes above this share of all sizes are drawn as large as the largest allowed. */
const CAP = 0.95;

/**
 * The size at which a dot is as large as it may be: the 95th percentile of the sizes, so one
 * huge value does not shrink every other dot; one for sizes that are all zero or none.
 */
function capOf(sizes: readonly number[]): number {
	const sorted = sizes.map((size) => Math.max(0, size)).toSorted((a, b) => a - b);
	const cap = quantileSorted(sorted, CAP) ?? 0;
	return cap > 0 ? cap : 1;
}

/**
 * Each size's radius: the area in proportion to the size, the most radius at the cap
 * (`capOf`) and past it. A size whose area would be less than the least radius's is drawn at
 * the least, so no dot is too small to see or for a pointer to find.
 */
export function sizedRadii(
	sizes: readonly number[],
	radius: { least: number; most: number },
): (size: number) => number {
	const cap = capOf(sizes);
	return (size) => {
		const share = Math.min(1, Math.max(0, size) / cap);
		return Math.max(radius.least, radius.most * Math.sqrt(share));
	};
}
