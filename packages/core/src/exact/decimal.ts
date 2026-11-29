import { Big } from "big.js";

// The text forms are in `text.ts`, which needs no decimal library; they are named here too for
// the code that reads exact values where it divides them.
export { formatExact, parseExact } from "./text";

/**
 * Exact numbers are whole numbers of minor units (cents at scale 2). They are `bigint` from
 * the aggregate to the cell, where they become text. They never pass through a `number`.
 */
export type Exact = bigint;

/** The size no aggregate can reach (see the bound in laws/exact.laws.test.ts) and no cell may pass. */
export const EXACT_LIMIT: Exact = 10n ** 100n;

/**
 * Rounding mode 1 in big.js: half away from zero, the rule every number on screen is written
 * with too (Intl's `halfExpand`, `format/write.ts`), so a value rounds one way wherever it is.
 */
const HALF_AWAY_FROM_ZERO = 1;

/** A big.js constructor that rounds every division to `places` decimal places, half away from zero. */
function decimalAt(places: number): Big.BigConstructor {
	const D = Big();
	D.DP = places;
	D.RM = HALF_AWAY_FROM_ZERO;
	return D;
}

/**
 * `numerator / denominator` to `places` decimal places, as a whole number of 10^-places,
 * rounded half away from zero in one step. Null when the denominator is zero.
 */
export function divideExact(numerator: Exact, denominator: Exact, places: number): Exact | null {
	if (denominator === 0n) return null;
	const D = decimalAt(places);
	const quotient = D(numerator).div(D(denominator));
	return BigInt(quotient.times(D(10).pow(places)).toFixed(0));
}
