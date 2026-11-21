import { divideExact, EXACT_LIMIT, formatExact, parseExact } from "../exact/decimal";
import { decimalPlaces } from "../exact/text";
import type { Cell } from "../query/types";

/**
 * A number while the oracle computes: exact as a fraction of big integers, or a float.
 * Exact stays exact until one value is rounded, once, at the end.
 */
export type Num =
	| { exact: true; n: bigint; d: bigint; scale: number }
	| { exact: false; x: number };

export const exactNum = (minor: bigint, scale: number): Num => ({
	exact: true,
	n: minor,
	d: 10n ** BigInt(scale),
	scale,
});

/** The number a result cell holds, or null. */
export function numOf(cell: Cell): Num | null {
	if (cell === null || typeof cell === "string" || typeof cell === "boolean") return null;
	if (typeof cell === "number") return { exact: false, x: cell };
	const scale = decimalPlaces(cell.v);
	const minor = parseExact(cell.v, scale);
	return minor === undefined ? null : exactNum(minor, scale);
}

const toFloat = (a: Num) => (a.exact ? Number(a.n) / Number(a.d) : a.x);

/** + - * exactly when both sides are exact; float when either is. */
export function combine(op: "+" | "-" | "*", a: Num, b: Num): Num {
	if (a.exact && b.exact) {
		const scale = Math.max(a.scale, b.scale);
		if (op === "*") return { exact: true, n: a.n * b.n, d: a.d * b.d, scale };
		const n = op === "+" ? a.n * b.d + b.n * a.d : a.n * b.d - b.n * a.d;
		return { exact: true, n, d: a.d * b.d, scale };
	}
	const [x, y] = [toFloat(a), toFloat(b)];
	return { exact: false, x: op === "+" ? x + y : op === "-" ? x - y : x * y };
}

/** Division by zero or null is null. */
export function divide(a: Num, b: Num): Num | null {
	if (a.exact && b.exact) {
		if (b.n === 0n) return null;
		return { exact: true, n: a.n * b.d, d: a.d * b.n, scale: Math.max(a.scale, b.scale) };
	}
	const y = toFloat(b);
	return y === 0 ? null : { exact: false, x: toFloat(a) / y };
}

/**
 * The cell for a computed number. Exact values are rounded once, half away from zero, to
 * `max(scale, 6)` places for a quotient or their own scale otherwise. A value at or past
 * 10^100 is null: it is outside the exact domain.
 */
export function cellOf(value: Num | null, quotient: boolean): Cell {
	if (value === null) return null;
	if (!value.exact) return Number.isFinite(value.x) ? value.x : null;
	const places = quotient ? Math.max(value.scale, 6) : value.scale;
	const rounded = divideExact(value.n, value.d, places);
	if (rounded === null) return null;
	const size = rounded < 0n ? -rounded : rounded;
	if (size >= EXACT_LIMIT * 10n ** BigInt(places)) return null;
	return { t: places === 0 ? "int" : "decimal", v: formatExact(rounded, places) };
}
