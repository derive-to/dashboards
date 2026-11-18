// How many digits a number is written in. One rule runs through every kind of number a tile
// writes (a plain one, money, a percent, a duration, an axis tick): a number that is not zero
// is never written as zero, and never as a row of zeros.

/** Under this size a number that is not zero is written by its power of ten: a row of zeros is not read. */
const MINUTE = 1e-6;

/** A number too small for its places by its first two figures (0.0004), and under a millionth by those and its power of ten (5.6E-17). */
export const fine = (size: number, minute = MINUTE): Intl.NumberFormatOptions =>
	size < minute
		? { notation: "scientific", maximumSignificantDigits: 2 }
		: { maximumSignificantDigits: 2 };

/**
 * How many digits a number keeps: `places` after the point, unless that would write a number
 * that is not zero as zero. Then it keeps its first figures (`fine`), so a value never reads
 * as nothing while it is something, nor as a row of zeros.
 */
export const digitsFor = (value: number, places: number): Intl.NumberFormatOptions =>
	value !== 0 && Math.abs(value) < 0.5 * 10 ** -places
		? fine(Math.abs(value))
		: { maximumFractionDigits: places };

/**
 * The digits a percent is written in, from its value and the whole it is a part of (1 for a
 * fraction, 100 for points). Whole percents read cleanly (67%); below 10% one decimal keeps
 * small rates apart (4.5%); under a twentieth of a percent a value that is not zero keeps its
 * first figures (`fine`), never "0.0%". The value is weighed against the whole, never divided
 * by it: the smallest float divided by a hundred is zero.
 */
export function percentDigits(value: number, whole: number): Intl.NumberFormatOptions {
	const size = Math.abs(value);
	if (value !== 0 && size < 0.0005 * whole) return fine(size, MINUTE * 0.01 * whole);
	const places = size >= 0.1 * whole || value === 0 ? 0 : 1;
	return { minimumFractionDigits: places, maximumFractionDigits: places };
}
