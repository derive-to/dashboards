/**
 * Exact numbers are whole numbers of minor units (cents at scale 2). They are `bigint` from
 * the aggregate to the cell, where they become text. They never pass through a `number`.
 */
export type Exact = bigint;

/** The size no aggregate can reach (see lean/Kernel/Exact.lean) and no cell may pass. */
export const EXACT_LIMIT: Exact = 10n ** 100n;

function abs(value: Exact): Exact {
	return value < 0n ? -value : value;
}

/** Minor units as decimal text: 1234 at scale 2 is "12.34"; -5 at scale 2 is "-0.05". */
export function formatExact(value: Exact, scale: number): string {
	const digits = abs(value)
		.toString()
		.padStart(scale + 1, "0");
	const whole = digits.slice(0, digits.length - scale);
	const fraction = scale === 0 ? "" : `.${digits.slice(digits.length - scale)}`;
	return `${value < 0n ? "-" : ""}${whole}${fraction}`;
}

const DECIMAL = /^(-?)(\d+)(?:\.(\d+))?$/u;

/** Decimal text as minor units. Undefined when it is not a number with at most `scale` places. */
export function parseExact(text: string, scale: number): Exact | undefined {
	const match = DECIMAL.exec(text);
	if (!match) return undefined;
	const [, sign, whole, fraction = ""] = match;
	if (fraction.length > scale) return undefined;
	const units = BigInt(`${whole}${fraction.padEnd(scale, "0")}`);
	return sign === "-" ? -units : units;
}

/**
 * `numerator / denominator` to `places` decimal places, as a whole number of 10^-places,
 * rounded half to even. Null when the denominator is zero.
 */
export function divideExact(numerator: Exact, denominator: Exact, places: number): Exact | null {
	if (denominator === 0n) return null;
	const negative = numerator < 0n !== denominator < 0n;
	const scaled = abs(numerator) * 10n ** BigInt(places);
	const divisor = abs(denominator);
	const quotient = scaled / divisor;
	const twice = (scaled % divisor) * 2n;
	const roundUp = twice > divisor || (twice === divisor && quotient % 2n === 1n);
	const rounded = roundUp ? quotient + 1n : quotient;
	return negative ? -rounded : rounded;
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
