// A part's exact share of a sum of floats too large for a float: every finite float is a whole
// number times a power of two, so the sum is added exactly in whole numbers, and the quotient is
// rounded once, as a reader's would be. Rounding the sum and then the quotient would round twice
// and could land a step under a tie (0.375 read as 0.37499999999999994, written 37%, not 38%).

/** A float at or above zero as a whole number and the power of two it is times. */
function partsOf(value: number): { whole: bigint; power: number } {
	const view = new DataView(new ArrayBuffer(8));
	view.setFloat64(0, value);
	const high = view.getUint32(0);
	const fraction = (BigInt(high & 0xf_ff_ff) << 32n) | BigInt(view.getUint32(4));
	const exponent = (high >>> 20) & 0x7_ff;
	return exponent === 0
		? { whole: fraction, power: -1074 }
		: { whole: fraction | (1n << 52n), power: exponent - 1075 };
}

/** How many binary digits a whole number above zero has. */
const digitsOf = (whole: bigint) => whole.toString(2).length;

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

/**
 * Each value's exact share of what all of them add up to, rounded once: for values at or above
 * zero, at least one above, whose sum is past what a float holds.
 */
export function exactShares(values: readonly number[]): (value: number) => number {
	const least = values.reduce((low, value) => Math.min(low, partsOf(value).power), 0);
	const wholeOf = (value: number) => {
		const { whole, power } = partsOf(value);
		return whole << BigInt(power - least);
	};
	const sum = values.reduce((all, value) => all + wholeOf(value), 0n);
	return (value) => {
		if (!Number.isFinite(value) || value < 0) return Number.NaN;
		const part = wholeOf(value);
		if (part === 0n) return 0;
		// Enough digits past the sum's that the quotient's float is rounded from its exact digits:
		// the remainder, when there is one, is kept as a last digit set, so a tie is never made.
		const shift = 64 + Math.max(0, digitsOf(sum) - digitsOf(part));
		const scaled = part << BigInt(shift);
		const quotient = scaled / sum;
		const sticky = scaled % sum === 0n ? quotient : quotient | 1n;
		return halved(Number(sticky), shift);
	};
}
