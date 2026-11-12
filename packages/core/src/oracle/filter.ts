import { NEGATION_OF, type Op, type PositiveOp } from "../query/filter";
import type { Primitive } from "../types/primitives";

/**
 * How text is compared. `binary` is code-point equality and order. `ci` folds case first.
 */
export type Collation = "binary" | "ci";

/**
 * The fold used for "ci".
 *
 * TODO(M0): replace with the Unicode simple case-folding table shipped with core, so the
 * database functions built from the same table agree exactly. `toLowerCase` differs from
 * simple folding for a small set of characters.
 */
export function fold(text: string): string {
	return text.toLowerCase();
}

function key(value: Primitive, collation: Collation): Primitive {
	return typeof value === "string" && collation === "ci" ? fold(value) : value;
}

/** Code-point order for strings, numeric order for numbers, false before true. */
function compare(a: Exclude<Primitive, null>, b: Exclude<Primitive, null>): number | undefined {
	if (typeof a !== typeof b) return undefined;
	if (typeof a === "string" && typeof b === "string") {
		if (a === b) return 0;
		const ia = a[Symbol.iterator]();
		const ib = b[Symbol.iterator]();
		for (;;) {
			const ca = ia.next();
			const cb = ib.next();
			if (ca.done && cb.done) return 0;
			if (ca.done) return -1;
			if (cb.done) return 1;
			const pa = ca.value.codePointAt(0) as number;
			const pb = cb.value.codePointAt(0) as number;
			if (pa !== pb) return pa < pb ? -1 : 1;
		}
	}
	if (typeof a === "number" && typeof b === "number") return a === b ? 0 : a < b ? -1 : 1;
	if (typeof a === "boolean" && typeof b === "boolean") return a === b ? 0 : a ? 1 : -1;
	return undefined;
}

function positive(
	value: Exclude<Primitive, null>,
	op: PositiveOp,
	values: readonly Primitive[],
	collation: Collation,
): boolean {
	const v = key(value, collation) as Exclude<Primitive, null>;
	const operands = values.map((x) => key(x, collation));
	switch (op) {
		case "equals": {
			const [x] = operands;
			return x !== null && x !== undefined && compare(v, x) === 0;
		}
		case "in":
			return operands.some((x) => x !== null && compare(v, x) === 0);
		case "contains":
		case "startsWith": {
			const [x] = operands;
			if (typeof v !== "string" || typeof x !== "string") return false;
			return op === "contains" ? v.includes(x) : v.startsWith(x);
		}
		case "gt":
		case "gte":
		case "lt":
		case "lte": {
			const [x] = operands;
			if (x === null || x === undefined) return false;
			const c = compare(v, x);
			if (c === undefined) return false;
			return op === "gt" ? c > 0 : op === "gte" ? c >= 0 : op === "lt" ? c < 0 : c <= 0;
		}
		case "between": {
			const [lo, hi] = operands;
			if (lo === null || lo === undefined || hi === null || hi === undefined) return false;
			const a = compare(v, lo);
			const b = compare(v, hi);
			return a !== undefined && b !== undefined && a >= 0 && b <= 0;
		}
	}
}

/**
 * The truth table every engine must match. A leaf is true or false, never unknown.
 *
 * - A positive operator on null is false.
 * - A negative operator is exactly NOT of its positive, so on null it is true.
 * - `in []` is false and `notIn []` is true.
 * - `between` is inclusive at both ends.
 * - `set` and `notSet` are the only tests that look at null.
 */
export function evaluateLeaf(
	value: Primitive | undefined,
	op: Op,
	values: readonly Primitive[],
	collation: Collation = "binary",
): boolean {
	const v = value === undefined ? null : value;
	if (op === "set") return v !== null;
	if (op === "notSet") return v === null;
	if (op === "notEquals" || op === "notIn" || op === "notContains") {
		return !evaluateLeaf(v, NEGATION_OF[op], values, collation);
	}
	if (v === null) return false;
	return positive(v, op, values, collation);
}
