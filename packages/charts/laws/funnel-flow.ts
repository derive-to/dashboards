import { flowOf } from "../src/kinds/funnel-flow";

// The rates through a funnel, worked out here from the raw values apart from the chart's own
// code, for the laws to hold the chart's flow against.

/** A value as the chart must read it: one that is not finite is missing. */
export const clean = (v: number | null) => (v === null || !Number.isFinite(v) ? null : v);

/**
 * Each step's share of the step before, worked out here from the raw values and not by the
 * chart's own code: none for the first step, next to a missing step, or after a step of zero.
 */
const ratesOf = (list: readonly (number | null)[]) =>
	list.map((raw, i) => {
		const v = clean(raw);
		const before = i === 0 ? null : clean(list[i - 1] ?? null);
		return v === null || before === null || before <= 0 ? null : v / before;
	});

/** Whether two rates are the same, both unknown or equal but for rounding. */
const same = (a: number | null, b: number | null) =>
	a === b || (a !== null && b !== null && Math.abs(a - b) <= 1e-12 * Math.abs(b));

/** Whether the chart's rates are the ones worked out here. */
export const ratesAgree = (list: readonly (number | null)[]) => {
	const want = ratesOf(list);
	return flowOf(list.map((v) => clean(v))).rate.every((r, i) => same(r, want[i] ?? null));
};

/** Whether the step marked as the leak keeps no larger a share than any other step. */
export const leakIsLowest = (list: readonly (number | null)[]) => {
	const leak = flowOf(list.map((v) => clean(v))).leak;
	const rates = ratesOf(list);
	const known = rates.filter((r): r is number => r !== null);
	if (leak === null) return known.length < 2;
	const marked = rates[leak] ?? null;
	return known.length >= 2 && marked !== null && known.every((r) => marked <= r);
};

/** The rates on either side of every step with no value. */
export const ratesAcrossGaps = (list: readonly (number | null)[]) => {
	const rate = flowOf(list.map((v) => clean(v))).rate;
	return list.flatMap((v, i) => (clean(v) === null ? [rate[i] ?? null, rate[i + 1] ?? null] : []));
};
