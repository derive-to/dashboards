import { finiteOrNone } from "./clean";
import { measure } from "./format";
import { exactShares } from "./ratio";
import { otherLast } from "./rows";
import { addUp } from "./sum";
import type { Reference, Series, Value } from "./types";

// What may be added up, and shares of a whole. Only values that add up are stacked: a rate or
// an average on top of another is a height that means nothing, so a chart asked to stack them
// draws them apart instead: columns side by side, and an area as lines.

/**
 * Shares of one whole, what some values add up to: a value's share is it over their sum, as a
 * reader works it out. Values whose sum is past what a number holds are added exactly in whole
 * numbers: two values near that limit are each a half, not each nothing of a sum past it. There is no whole, and so no share, when the values add up to nothing, or when one
 * is below zero or not a finite number: a whole with a negative part has no parts to speak of.
 * A share above zero too small for a number stays above zero, so it is never written as none.
 * Every chart that says a share of a whole takes it from here.
 */
export function shareOf(values: readonly number[]): (value: number) => number | null {
	// Not a spread: a long list would not fit on the stack.
	const most = values.reduce((top, value) => Math.max(top, value), 0);
	const whole = most > 0 && Number.isFinite(most) && values.every((value) => value >= 0);
	if (!whole) return () => null;
	// A share is the quotient a reader works out, rounded once (9 of 24 is 0.375, not a hair
	// under): a sum a float holds exactly is divided by; any other is added exactly in whole
	// numbers first (`exactShares`).
	const sum = addUp(values);
	// The sum is exact (as whole numbers' sums are) when what is left of the values less it is
	// none; then one division rounds once. Else it was rounded, or is past what a number holds.
	const exact = Number.isFinite(sum) && addUp([...values, -sum]) === 0;
	const of = exact ? (value: number) => value / sum : exactShares(values);
	return (value) => {
		const share = of(value);
		return share === 0 && value > 0 ? Number.MIN_VALUE : finiteOrNone(share);
	};
}

/**
 * Each value as its share of its place's total, missing values counted as none. A place has
 * no shares when its values have no whole (`shareOf`): drawing a negative as nothing would be
 * drawing a number that is not there.
 */
function shares(series: readonly (readonly Value[])[], places: number): Value[][] {
	const at = (values: readonly Value[], i: number) => values[i] ?? null;
	const wholes = Array.from({ length: places }, (_v, i) =>
		shareOf(series.map((values) => at(values, i) ?? 0)),
	);
	return series.map((values) =>
		Array.from({ length: places }, (_v, i) => {
			const value = at(values, i);
			const share = wholes[i];
			return value === null || share === undefined ? null : share(value);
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
