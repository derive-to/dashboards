import { measure } from "./format";
import { otherLast } from "./rows";
import type { Reference, Series, Value } from "./types";

// What may be added up, and shares of a whole. Only values that add up are stacked: a rate or
// an average on top of another is a height that means nothing, so a chart asked to stack them
// draws them apart instead: columns side by side, and an area as lines.

/**
 * Each value as its share of its place's total. A place has no shares when its total is not
 * above zero, or when any value there is below zero: a whole with a negative part has no parts
 * to speak of, and drawing the negative as nothing would be drawing a number that is not there.
 */
function shares(series: readonly (readonly Value[])[], places: number): Value[][] {
	const at = (values: readonly Value[], i: number) => values[i] ?? null;
	// A place's values are read over its largest, so their total never passes what a float
	// holds: two parts near that limit are each a half, not each nothing of a total past it.
	const wholes = Array.from({ length: places }, (_v, i) => {
		const parts = series.map((values) => at(values, i) ?? 0);
		const most = Math.max(0, ...parts);
		const whole = parts.some((part) => part < 0) || most <= 0;
		return { most, total: whole ? 0 : parts.reduce((sum, part) => sum + part / most, 0) };
	});
	return series.map((values) =>
		Array.from({ length: places }, (_v, i) => {
			const value = at(values, i);
			const { most, total } = wholes[i] ?? { most: 0, total: 0 };
			return value === null || total <= 0 ? null : value / most / total;
		}),
	);
}

/** Whether every series' values may be added to the others'. */
export const addsUp = (series: readonly Series[]) =>
	series.every((s) => s.measure.additive !== false);

/**
 * How a share of a whole reads: a percent, named as a share of its measure, so a reader who
 * cannot see the picture does not take 25% for the amount. Shares of one whole add up. Every
 * chart that draws shares (areas and columns as shares, a stack of shares) names them by this.
 */
export const shareMeasure = (label: string, locale?: string) =>
	measure(`${label}, share of total`, {
		percent: true,
		additive: true,
		...(locale === undefined ? {} : { locale }),
	});

/** The series as shares of each place's total, read as percents. */
export function asShares(series: readonly Series[], places: number, locale?: string): Series[] {
	const parts = shares(
		series.map((s) => s.values),
		places,
	);
	return series.map((s, i) => {
		// A share is a new number: the series' own texts and comparison period do not go with it.
		const { previous: _previous, texts: _texts, ...rest } = s;
		return { ...rest, values: parts[i] ?? [], measure: shareMeasure(s.measure.label, locale) };
	});
}

/** The series in the order they are stacked or stood side by side: as given, with Other last, so it is on top. */
export const stackOrder = (series: readonly Series[]): Series[] => otherLast(series);

/**
 * The levels a chart of shares is read against: each a share of the whole, from none of it to
 * all of it. A level outside that has no place on a scale that ends at the whole, so it is not
 * drawn: the stack fills the plot, whatever a host asks to mark.
 */
export const levelsOfShares = (references: readonly Reference[] | undefined): Reference[] =>
	(references ?? []).filter((level) => level.value >= 0 && level.value <= 1);
