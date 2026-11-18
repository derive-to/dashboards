// The smallest and largest of a list, however long. Not `Math.min(...list)`: the arguments of
// a call are put on the stack, and a list of a few hundred thousand values does not fit there.

/** The largest of some numbers, or `floor` when there are none or all are below it. */
export const most = (values: readonly number[], floor = Number.NEGATIVE_INFINITY) =>
	values.reduce((found, value) => Math.max(found, value), floor);

/** The smallest of some numbers, or `ceiling` when there are none or all are above it. */
export const least = (values: readonly number[], ceiling = Number.POSITIVE_INFINITY) =>
	values.reduce((found, value) => Math.min(found, value), ceiling);

/** Fraction along a finite range. Halving both ends keeps a span across the largest floats finite. */
export function fractionAlong(low: number, high: number): (value: number) => number {
	const span = high - low;
	if (span === 0) return () => 0;
	if (Number.isFinite(span)) return (value) => (value - low) / span;
	const halfSpan = high / 2 - low / 2;
	return (value) => (value / 2 - low / 2) / halfSpan;
}
