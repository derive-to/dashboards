import { fsum } from "d3-array";

// What some numbers add up to: d3's `fsum`, which rounds once, so the sum is the same in any
// order and as near the true sum as a float holds. Past what a number holds `fsum` gives NaN, as
// its running parts meet an infinity of each sign; the sum is then an infinity, as plain
// addition gives, so a sum too large is never read as a missing one.

/** What some numbers add up to, each read by `of` when given. */
export function addUp<T>(values: Iterable<T>, of: (value: T) => number = Number): number {
	const sum = fsum(values, of);
	if (!Number.isNaN(sum)) return sum;
	let plain = 0;
	for (const value of values) plain += of(value);
	return plain;
}
