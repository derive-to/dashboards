import type { Measure, Series, Value } from "../data/types";

// Stacking. Values above zero stack up from it and values below stack down, so a loss hangs
// under the line and never eats into a gain. Only values that add up are stacked: a rate or an
// average on top of another is a height that means nothing, so a chart asked to stack them
// draws them side by side instead.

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

/**
 * Each value as its share of its place's total. A place has no shares when its total is not
 * above zero, or when any value there is below zero: a whole with a negative part has no parts
 * to speak of, and drawing the negative as nothing would be drawing a number that is not there.
 */
function shares(series: readonly (readonly Value[])[], places: number): Value[][] {
	const at = (values: readonly Value[], i: number) => values[i] ?? null;
	const totals = Array.from({ length: places }, (_v, i) =>
		series.some((values) => (at(values, i) ?? 0) < 0)
			? 0
			: series.reduce((sum, values) => sum + (at(values, i) ?? 0), 0),
	);
	return series.map((values) =>
		Array.from({ length: places }, (_v, i) => {
			const value = at(values, i);
			const total = totals[i] ?? 0;
			return value === null || total <= 0 ? null : value / total;
		}),
	);
}

/** Whether every series' values may be added to the others'. */
export const addsUp = (series: readonly Series[]) =>
	series.every((s) => s.measure.additive !== false);

/** How a share reads: a percent of the whole. */
function shareMeasure(label: string, locale?: string): Measure {
	const format = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 });
	const short = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 });
	return {
		label,
		tick: (value) => short.format(value),
		text: (value) => format.format(value),
		additive: true,
	};
}

/** The series as shares of each place's total, read as percents. */
export function asShares(series: readonly Series[], places: number, locale?: string): Series[] {
	const parts = shares(
		series.map((s) => s.values),
		places,
	);
	return series.map((s, i) => {
		const { previous: _previous, ...rest } = s;
		return { ...rest, values: parts[i] ?? [], measure: shareMeasure(s.measure.label, locale) };
	});
}
