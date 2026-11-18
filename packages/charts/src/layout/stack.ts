import type { Value } from "../data/types";

// Stacking. Values above zero stack up from it and values below stack down, so a loss hangs
// under the line and never eats into a gain. (Which values may be stacked at all, and shares of
// a whole, are the data's to say: `data/shares.ts`.)

/** Where a series' value sits in its stack: from where the ones before it ended. */
export type Span = { from: number; to: number };

/** Each series' span at each place, `[series][place]`; nothing where it has no value. */
export function stacked(
	series: readonly (readonly Value[])[],
	places: number,
): (Span | undefined)[][] {
	const ends = {
		up: Array.from({ length: places }, () => 0),
		down: Array.from({ length: places }, () => 0),
	};
	return series.map((values) =>
		Array.from({ length: places }, (_v, i) => {
			const value = values[i] ?? null;
			return value === null ? undefined : pushed(value >= 0 ? ends.up : ends.down, i, value);
		}),
	);
}

/** The span a value takes on the stack at a place, the stack growing by it. */
function pushed(stack: number[], place: number, value: number): Span {
	const from = stack[place] ?? 0;
	stack[place] = from + value;
	return { from, to: from + value };
}

/** Every height an axis must reach for some series stacked at each place. */
export const stackHeights = (series: readonly (readonly Value[])[], places: number) =>
	stackEnds(stacked(series, places));

/**
 * How far each stack reaches, for the axis: every span's far end, with the float's last digits
 * rounded off, so shares that add up to a hair over one do not push the axis past 100%.
 */
function stackEnds(spans: readonly (readonly (Span | undefined)[])[]): number[] {
	return spans
		.flat()
		.flatMap((span) => (span === undefined ? [] : [Number(span.to.toPrecision(12))]));
}
