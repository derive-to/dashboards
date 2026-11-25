// A quotient of two whole numbers as the float nearest it, rounded once, as a reader's would be.
// A share worked out in exact decimals is such a quotient: dividing two floats that each hold
// it rounds three times, and can land a step under a tie (0.375 read as 0.37499999999999994,
// written 37%, not 38%).

/** Past this, a whole number is not held exactly by a float. */
const SAFE = BigInt(Number.MAX_SAFE_INTEGER);

/** How many binary digits a whole number above zero has. */
const bitsOf = (whole: bigint) => whole.toString(2).length;

/** A float divided by a power of two, in steps a float holds. */
function halved(value: number, times: number): number {
	let left = times;
	let result = value;
	while (left > 0) {
		const step = Math.min(left, 1000);
		result *= 2 ** -step;
		left -= step;
	}
	return result;
}

/** A quotient of whole numbers at or above zero, the denominator above it, rounded once. */
function nearestOf(numerator: bigint, denominator: bigint): number {
	// Two whole numbers a float holds exactly are divided once, so rounded once.
	if (numerator <= SAFE && denominator <= SAFE) return Number(numerator) / Number(denominator);
	// Enough binary digits past the denominator's that the float is rounded from the quotient's
	// own: the remainder, when there is one, is kept as a last digit set, so a tie is never made.
	const shift = 64 + Math.max(0, bitsOf(denominator) - bitsOf(numerator));
	const scaled = numerator << BigInt(shift);
	const quotient = scaled / denominator;
	const sticky = scaled % denominator === 0n ? quotient : quotient | 1n;
	return halved(Number(sticky), shift);
}

/** A quotient of whole numbers as the float nearest it, rounded once; none for a denominator of zero. */
export function nearest(numerator: bigint, denominator: bigint): number {
	if (denominator === 0n) return Number.NaN;
	const sign = numerator < 0n === denominator < 0n ? 1 : -1;
	const size = (whole: bigint) => (whole < 0n ? -whole : whole);
	return sign * nearestOf(size(numerator), size(denominator));
}
