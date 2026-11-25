// How a dot shows a size: its area in proportion to it, from zero up to the largest size, which
// is drawn at the most radius. A scatter and a swarm both size their dots by this one rule, so a
// reader who learns one reads the other alike. No dot is drawn smaller than the least radius,
// so the smallest sizes may share it. No size is capped: a cap would draw a large size as large
// as a much smaller one, which misstates the data, while one very large size making the rest
// small is what the data says, and a key gives the values.

/**
 * The size a dot is drawn widest at: the largest size given. One for sizes that are all zero
 * or none, so every dot is then at the least radius.
 */
export function largestSize(sizes: readonly number[]): number {
	const largest = sizes.reduce((most, size) => Math.max(most, size), 0);
	return largest > 0 ? largest : 1;
}

/**
 * Each size's radius: the area in proportion to the size, the most radius at the largest
 * (`largestSize`). A size whose area would be less than the least radius's is drawn at the
 * least, so no dot is too small to see or for a pointer to find.
 */
export function sizedRadii(
	largest: number,
	radius: { least: number; most: number },
): (size: number) => number {
	return (size) => {
		const share = Math.min(1, Math.max(0, size) / largest);
		return Math.max(radius.least, radius.most * Math.sqrt(share));
	};
}
