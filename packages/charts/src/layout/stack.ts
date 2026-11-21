import type { Value } from "../data/types";

// Stacking, done once a chart. Values above zero stack up from it and values below stack down,
// so a loss hangs under the line and never eats into a gain. (Which values may be stacked at
// all, and shares of a whole, are the data's to say: `data/shares.ts`.) A stack is two rows of
// numbers a series, where each value starts and where it ends, with nothing (NaN) where a series
// has no value; it is made in one pass that also finds how far the stacks reach, so the axis
// and the marks read the same stack and no point is ever made into an object or a string.

/** Each series' value's start and end at each place, `[series][place]`, NaN where it has none. */
export type Stack = {
	from: readonly Float64Array[];
	to: readonly Float64Array[];
	places: number;
	/**
	 * The lowest and highest a stack reaches, for the axis; none with no value. The float's last
	 * digits are rounded off, so shares a hair over one do not push the axis past 100%.
	 */
	reach: readonly number[];
};

/** One series stacked on the piles so far, which it grows: its values' starts and ends. */
function pushed(values: readonly Value[], piles: { up: Float64Array; down: Float64Array }) {
	const from = new Float64Array(piles.up.length).fill(Number.NaN);
	const to = new Float64Array(piles.up.length).fill(Number.NaN);
	for (let i = 0; i < from.length; i++) {
		const value = values[i] ?? null;
		if (value === null) continue;
		const pile = value >= 0 ? piles.up : piles.down;
		from[i] = pile[i] ?? 0;
		to[i] = (pile[i] ?? 0) + value;
		pile[i] = to[i] ?? 0;
	}
	return { from, to };
}

/**
 * Each series' values with a missing one as zero wherever another series has a value at that
 * place: what a band stacks, so the bands above rest on the band below and none breaks off
 * there. A place where no series has a value stays empty, a break in every band.
 */
function zeroed(series: readonly (readonly Value[])[], places: number): Value[][] {
	const some = Array.from({ length: places }, (_p, i) =>
		series.some((values) => (values[i] ?? null) !== null),
	);
	return series.map((values) => some.map((filled, i) => values[i] ?? (filled ? 0 : null)));
}

/**
 * The series stacked at each of `places` places. A column leaves a missing value out (`gap`); a
 * band stacks it as zero where the place has other values (`zero`).
 */
export function stackOf(
	series: readonly (readonly Value[])[],
	places: number,
	missing: "gap" | "zero" = "gap",
): Stack {
	const piles = { up: new Float64Array(places), down: new Float64Array(places) };
	const given = missing === "zero" ? zeroed(series, places) : series;
	const stacked = given.map((values) => pushed(values, piles));
	const to = stacked.map((one) => one.to);
	// A stack past what a float holds has no height to reach: the axis reaches the rest.
	let [low, high] = [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY];
	for (const ends of to)
		for (const end of ends)
			if (Number.isFinite(end)) [low, high] = [Math.min(low, end), Math.max(high, end)];
	const settled = (value: number) => Number(value.toPrecision(12));
	const reach = low <= high ? [settled(low), settled(high)] : [];
	return { from: stacked.map((one) => one.from), to, places, reach };
}

/** Whether a series has a value at a place in a stack. */
export const stackedAt = (stack: Stack, series: number, place: number): boolean =>
	!Number.isNaN(stack.to[series]?.[place] ?? Number.NaN);
