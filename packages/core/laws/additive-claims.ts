import type { Cell } from "../src/index";
import { combine, type Num, numOf } from "../src/result/number";

/**
 * Whether one group's value is its parts' values folded by a merge: the check the additive
 * laws (`additive.laws`) and the whole of a time series (`whole.laws`) both make. How values
 * are compared is said in `additive.laws`: exact cells exactly, a rounded quotient to within a
 * hundred-thousandth per part, floats to within a billionth of the largest value.
 */

export type Fold = "sum" | "min" | "max";
const less = (a: Num, b: Num) => {
	const off = combine("-", a, b);
	return off.exact ? off.n < 0n : off.x < 0;
};
const FOLDS: Record<Fold, (a: Num, b: Num) => Num> = {
	sum: (a, b) => combine("+", a, b),
	min: (a, b) => (less(b, a) ? b : a),
	max: (a, b) => (less(a, b) ? b : a),
};

const size = (value: Num) => (value.exact ? 0 : Math.abs(value.x));
const magnitude = (n: bigint) => (n < 0n ? -n : n);

/** Whether the parts, folded, are the whole: as the note in `additive.laws` compares them. */
function folds(fold: Fold, parts: readonly Num[], whole: Num): boolean {
	const [first, ...rest] = parts;
	if (first === undefined) return false;
	const folded = rest.reduce((a, b) => FOLDS[fold](a, b), first);
	const off = combine("-", folded, whole);
	if (!off.exact)
		return Math.abs(off.x) <= 1e-9 * Math.max(1, size(whole), ...parts.map((p) => size(p)));
	const rounded = whole.exact && whole.scale >= 6;
	return rounded ? magnitude(off.n) * 100_000n <= BigInt(parts.length) * off.d : off.n === 0n;
}

/** One group's cell in a column, and the cells of its parts. */
export type Claim = { column: string; whole: Cell; parts: readonly Cell[] };

const isZero = (value: Num) => (value.exact ? value.n === 0n : value.x === 0);

/**
 * Whether a claim holds, for a measure and a calc alike. The parts with no value add nothing;
 * a column with no part that has a value has none itself, or is the zero a sum of nothing is.
 */
export function holds(fold: Fold, claim: Claim): boolean {
	const parts = claim.parts.map((cell) => numOf(cell));
	const present = parts.flatMap((p) => (p === null ? [] : [p]));
	const whole = numOf(claim.whole);
	if (whole === null) return present.length === 0;
	return present.length === 0 ? fold === "sum" && isZero(whole) : folds(fold, present, whole);
}
