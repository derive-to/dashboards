import { tickIncrement, ticks } from "d3-array";

// The two continuous scales the charts need, as numbers only: a linear span made nice and its
// ticks, and the square-root scale a scatter sizes its dots by. D3's own `scaleLinear` and
// `scaleSqrt` interpolate any value (colours, strings, dates), and so bring d3-interpolate and
// d3-color into every chart with a value axis. These follow D3's steps exactly, on numbers,
// with D3's own `tickIncrement` and `ticks`; `laws/linear.laws.test.ts` checks them against
// `d3-scale` on generated spans.

/** How many times D3 rounds a span's ends before it settles. */
const ROUNDS = 10;

/**
 * A span's ends rounded out to the step its ticks would take, as D3's `scaleLinear().nice(count)`
 * rounds them: again until the step stops changing. A reversed span keeps its direction.
 */
export function niceSpan(low: number, high: number, count: number): [number, number] {
	const reversed = high < low;
	let start = reversed ? high : low;
	let stop = reversed ? low : high;
	let before: number | undefined;
	for (let round = 0; round < ROUNDS; round++) {
		const step = tickIncrement(start, stop, count);
		if (step === before) return reversed ? [stop, start] : [start, stop];
		if (step > 0) {
			start = Math.floor(start / step) * step;
			stop = Math.ceil(stop / step) * step;
		} else if (step < 0) {
			start = Math.ceil(start * step) / step;
			stop = Math.floor(stop * step) / step;
		} else break;
		before = step;
	}
	return [low, high];
}

/** The round numbers between a span's ends, as D3's `scaleLinear().ticks(count)` names them. */
export const spanTicks = (from: number, to: number, count: number) => ticks(from, to, count);

/** A value's place between two ends, D3's `normalize`: the middle for a span of none. */
const along = (a: number, b: number) => {
	const span = b - a;
	if (span === 0 || Number.isNaN(span)) {
		const middle = Number.isNaN(span) ? Number.NaN : 0.5;
		return () => middle;
	}
	return (x: number) => (x - a) / span;
};

/** A signed square root, as D3's square-root scale transforms. */
const signedRoot = (x: number) => (x < 0 ? -Math.sqrt(-x) : Math.sqrt(x));

/**
 * D3's `scaleSqrt().domain(domain).range(range).clamp(true)` on numbers: a value's square root
 * placed between the roots of the domain's ends, held inside the domain.
 */
export function sqrtScale(
	domain: readonly [number, number],
	range: readonly [number, number],
): (value: number) => number {
	const [d0, d1] = domain;
	const [r0, r1] = range;
	const low = Math.min(d0, d1);
	const high = Math.max(d0, d1);
	const reversed = d1 < d0;
	const t = reversed
		? along(signedRoot(d1), signedRoot(d0))
		: along(signedRoot(d0), signedRoot(d1));
	const [a, b] = reversed ? [r1, r0] : [r0, r1];
	return (value) => {
		const u = t(signedRoot(Math.max(low, Math.min(high, value))));
		return a * (1 - u) + b * u;
	};
}
