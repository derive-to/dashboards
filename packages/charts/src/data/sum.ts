import { Adder, fsum } from "d3-array";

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

/**
 * What each tail of a list adds up to, with some more besides: the i-th is `more` and every value
 * from the i-th on, so the last, one past the list, is `more` alone. Each is the sum `addUp`
 * gives of the same numbers, rounded once (a full-precision adder from the end, which skips a
 * zero as `fsum` does), so every tail of a list of n costs n additions in all, not n each.
 */
export function tailSums<T>(
	values: readonly T[],
	of: (value: T) => number,
	more: readonly T[] = [],
): number[] {
	const adder = new Adder();
	const add = (one: T) => {
		const value = of(one);
		if (value) adder.add(value);
	};
	for (const one of more) add(one);
	const sums = [Number(adder)];
	for (const one of values.toReversed()) {
		add(one);
		sums.push(Number(adder));
	}
	return sums
		.toReversed()
		.map((sum, i) => (Number.isNaN(sum) ? addUp([...more, ...values.slice(i)], of) : sum));
}
