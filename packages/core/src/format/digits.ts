// How many digits a number is written in: the one rounding rule of every number the library
// writes (a plain one, money, a percent, a duration, an axis tick, a headline, a chart's label).
// Rounding never moves a number that is not zero by more than a tenth of itself (`MOST_MOVED`).
// A number keeps the places its column is written to while half a unit of the last of them is
// within that tenth; a smaller number keeps its first two figures instead. So 0.0049 and 0.0051
// read "0.0049" and "0.0051", never "0.0049" and "0.01"; nothing that is not zero reads as zero
// or as a row of zeros; and, since the places only grow as a number shrinks, a larger number
// never reads as the smaller. `laws/numbers.laws.test.ts` holds every writer to this.

/** The most rounding moves a number that is not zero, as a fraction of itself. */
export const MOST_MOVED = 0.1;

/** Under this size a number that is not zero is written by its power of ten: a row of zeros is not read. */
const MINUTE = 1e-6;

/** From this size a plain number's tick is written by its power of ten: past a thousand trillion the short scale has no word. */
const VAST = 1e15;

/**
 * Whether `places` after the point write a number of this size within `MOST_MOVED` of itself:
 * half a unit of the last place is at most that fraction of it. 0.05 holds two places; 0.045
 * does not ("0.05" would move it by a ninth), nor 0.0051 ("0.01" would nearly double it).
 */
export const holds = (size: number, places: number): boolean =>
	size >= (0.5 / MOST_MOVED) * 10 ** -places;

/** A number too small for its places: its first two figures (0.0049), and under a millionth those and its power of ten (5.6E-17). Two figures move it by a twentieth at most. */
export const fine = (size: number, minute = MINUTE): Intl.NumberFormatOptions =>
	size < minute
		? { notation: "scientific", maximumSignificantDigits: 2 }
		: { maximumSignificantDigits: 2 };

/** The digits a number is written in: `places` after the point while they hold it, else its first figures. */
export const digitsFor = (value: number, places: number): Intl.NumberFormatOptions =>
	value === 0 || holds(Math.abs(value), places)
		? { maximumFractionDigits: places }
		: fine(Math.abs(value));

/**
 * The digits an axis tick is written in, for a value, the whole it is a part of (1, or 100 for
 * percent points), and whether it is money. Three figures hold every round step an axis takes
 * (0.025, 12.5, 1.25K), where one decimal wrote 0.05, 0.1 and 0.15 all as 0.1, and move a tick
 * by a two-hundredth of itself at most. A number under a millionth of the whole comes with its
 * power of ten, as does a plain one past a thousand trillion; an amount of money that large is
 * read in its currency's short form ($15,000T), never as "$1.5E16".
 */
export function tickDigits(value: number, whole: number, money: boolean): Intl.NumberFormatOptions {
	const size = Math.abs(value);
	const far = value !== 0 && (size < MINUTE * whole || (size >= VAST * whole && !money));
	return far
		? { notation: "scientific", maximumSignificantDigits: 3 }
		: { notation: "compact", maximumSignificantDigits: 3 };
}

/** The most places after the point a percent is written to where none are asked for: as a plain number's. */
const PERCENT_PLACES = 2;

/**
 * The digits a percent is written in, from its value and the whole it is a part of (1 for a
 * fraction, 100 for points): two places at most, none where it is whole, as a plain number
 * (67%, 4.5%, 14.49%); one two places would move by more than a tenth of itself (under 0.05%)
 * keeps its first figures (`fine`), never "0.01%" for 0.006%. The value is weighed against the
 * whole, never divided by it: the smallest float divided by a hundred is zero.
 */
export function percentDigits(value: number, whole: number): Intl.NumberFormatOptions {
	return value === 0 || holds(Math.abs(value) * (100 / whole), PERCENT_PLACES)
		? { maximumFractionDigits: PERCENT_PLACES }
		: fine(Math.abs(value), MINUTE * 0.01 * whole);
}
