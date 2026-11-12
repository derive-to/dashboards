import { Big } from "big.js";

/**
 * Exact numbers are whole numbers of minor units (cents at scale 2). They are `bigint` from
 * the aggregate to the cell, where they become text. They never pass through a `number`.
 */
export type Exact = bigint;

/** The size no aggregate can reach (see lean/Kernel/Exact.lean) and no cell may pass. */
export const EXACT_LIMIT: Exact = 10n ** 100n;

/** Rounding mode 2 in big.js: half to even. */
const HALF_EVEN = 2;

/** A big.js constructor that rounds every division to `places` decimal places, half to even. */
function decimalAt(places: number): Big.BigConstructor {
	const D = Big();
	D.DP = places;
	D.RM = HALF_EVEN;
	return D;
}

/** Minor units as decimal text: 1234 at scale 2 is "12.34"; -5 at scale 2 is "-0.05". */
export function formatExact(value: Exact, scale: number): string {
	const D = decimalAt(scale);
	return D(value).div(D(10).pow(scale)).toFixed(scale);
}

/** The one form of decimal text, as Postgres prints `numeric`: no exponent, no bare point. */
const DECIMAL_TEXT = /^-?\d+(?:\.\d+)?$/u;

/** Decimal text as minor units. Undefined when it is not a number with at most `scale` places. */
export function parseExact(text: string, scale: number): Exact | undefined {
	if (!DECIMAL_TEXT.test(text)) return undefined;
	const D = decimalAt(scale);
	const units = D(text).times(D(10).pow(scale));
	return units.eq(units.round(0, 0)) ? BigInt(units.toFixed(0)) : undefined;
}

/**
 * `numerator / denominator` to `places` decimal places, as a whole number of 10^-places,
 * rounded half to even in one step. Null when the denominator is zero.
 */
export function divideExact(numerator: Exact, denominator: Exact, places: number): Exact | null {
	if (denominator === 0n) return null;
	const D = decimalAt(places);
	const quotient = D(numerator).div(D(denominator));
	return BigInt(quotient.times(D(10).pow(places)).toFixed(0));
}

/**
 * A stored exact value as minor units. `minor_units` columns hold whole numbers (as a number
 * or, past 2^53, as digit text); `decimal` columns hold decimal text at the declared scale.
 * Anything else is null: it is not an exact value of that column.
 */
export function storedExact(
	value: string | number | boolean | null,
	stored: "decimal" | "minor_units",
	scale: number,
): Exact | null {
	if (stored === "minor_units") {
		if (typeof value === "number") return Number.isSafeInteger(value) ? BigInt(value) : null;
		return typeof value === "string" && /^-?\d+$/u.test(value) ? BigInt(value) : null;
	}
	if (typeof value !== "string" && typeof value !== "number") return null;
	return parseExact(String(value), scale) ?? null;
}
