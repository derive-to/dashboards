import type { Exact } from "./decimal";

/** One row's operands, in the order of the coefficients. Null is SQL null. */
export type Operands = readonly (Exact | null)[];

export type ExactSum = {
	/** Null when no row contributed. */
	sum: Exact | null;
	/** The rows that contributed: those with no null operand. An average divides by this. */
	count: number;
};

/** c1*x1 + c2*x2 + ... for one row, or null when any operand is null. */
export function rowValue(coefficients: readonly Exact[], operands: Operands): Exact | null {
	let total = 0n;
	for (const [i, coefficient] of coefficients.entries()) {
		const operand = operands[i];
		if (operand === null || operand === undefined) return null;
		total += coefficient * operand;
	}
	return total;
}

/**
 * The exact sum of a linear row expression over a group. Each row is evaluated exactly; a
 * row with any null operand contributes nothing, to the sum and to the count alike. The
 * answer does not depend on row order and no intermediate value can overflow.
 */
export function sumLinear(coefficients: readonly Exact[], rows: readonly Operands[]): ExactSum {
	const values = rows.flatMap((operands) => {
		const value = rowValue(coefficients, operands);
		return value === null ? [] : [value];
	});
	if (values.length === 0) return { sum: null, count: 0 };
	return { sum: values.reduce((a, b) => a + b, 0n), count: values.length };
}
