import type { Measure, Series } from "../src/index";

// Sample data for the gallery: numbers that wander the same way every time the page is built.
// Every series over time in the gallery is walked here (`seriesOf`, `walk`, `rateOf`), and every
// random number a section draws comes from `stream`, so no picture changes from one build to the
// next. The exceptions are data short enough to read whole: rows, steps and points a section
// writes out by hand (ranked bars, funnels, waterfalls), and the shapes a section gives its own
// points from `stream` (a grid's cohorts, a scatter's accounts).

/** A repeatable stream of numbers from 0 to 1: the gallery draws the same data every time. */
export function stream(seed: number): () => number {
	let state = seed % 2_147_483_647;
	return () => {
		state = (state * 48_271) % 2_147_483_647;
		return state / 2_147_483_647;
	};
}

/**
 * A wandering series: it starts at `from`, grows by `growth` a step, and wobbles by `noise`.
 * With `running`, the last value is that share of itself: a period still running has only part
 * of its total so far.
 */
export function walk(
	count: number,
	how: { from: number; growth: number; noise: number; seed: number; running?: number },
): number[] {
	const next = stream(how.seed);
	let value = how.from;
	return Array.from({ length: count }, (_v, i) => {
		value *= 1 + how.growth + (next() - 0.5) * how.noise;
		const part = i === count - 1 ? (how.running ?? 1) : 1;
		return Math.round(value * part);
	});
}

/** The value a share of the way up a list, in order: the median at a half. */
export function quantile(values: readonly number[], share: number): number {
	const sorted = values.toSorted((a, b) => a - b);
	const at = (sorted.length - 1) * share;
	const low = sorted[Math.floor(at)] ?? 0;
	const high = sorted[Math.ceil(at)] ?? low;
	return low + (high - low) * (at - Math.floor(at));
}

/** How one series wanders, and how it is named and coloured. */
export type Walked = {
	label: string;
	slot: number;
	other?: boolean;
	from: number;
	growth: number;
	noise: number;
	seed: number;
	running?: number;
};

/** Series over some buckets, each named by its label and walked from its own start. */
export const seriesOf = (count: number, parts: readonly Walked[], measure: Measure): Series[] =>
	parts.map(({ label, slot, other, ...how }) => ({
		key: label,
		label,
		slot,
		measure,
		values: walk(count, how),
		...(other === true ? { other } : {}),
	}));

/** A series divided down to a rate: a walk is whole numbers, a rate is a fraction of one. */
export const rateOf = (series: Series, by: number): Series => ({
	...series,
	values: series.values.map((v) => (v === null ? null : v / by)),
});

/** A log-normal sample: most values near the middle, a long tail to the right. */
export function skewed(
	count: number,
	how: { middle: number; spread: number; seed: number },
): number[] {
	const next = stream(how.seed);
	return Array.from({ length: count }, () => {
		const normal = Math.sqrt(-2 * Math.log(next() || 1e-9)) * Math.cos(2 * Math.PI * next());
		return Math.round(how.middle * Math.exp(how.spread * normal));
	});
}
