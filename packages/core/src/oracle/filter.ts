import type { Op } from "../query/filter";
import type { Primitive } from "../types/primitives";
import { type Logic, leaf } from "./logic";

/** How text is compared. `binary` is code-point equality and order. `ci` folds case first. */
export type Collation = "binary" | "ci";

/**
 * The fold used for "ci".
 *
 * Known gap: this uses JavaScript's `toLowerCase`. The release will ship the Unicode simple
 * case-folding table instead, so the database functions built from the same table agree
 * exactly. The two differ for a small set of characters.
 */
export function fold(text: string): string {
	return text.toLowerCase();
}

function codePoints(text: string): number[] {
	return Array.from(text, (char) => char.codePointAt(0) ?? 0);
}

/** Code-point order, which is not the order of JavaScript's `<` on strings. */
function compareText(a: string, b: string): number {
	const [x, y] = [codePoints(a), codePoints(b)];
	const at = x.findIndex((point, i) => point !== y[i]);
	if (at === -1) return x.length - y.length;
	return at >= y.length ? 1 : (x[at] ?? 0) - (y[at] ?? 0);
}

/** Negative, zero or positive; undefined when the two values cannot be compared. */
export function compare(a: Primitive, b: Primitive): number | undefined {
	if (typeof a === "string" && typeof b === "string") return compareText(a, b);
	if (typeof a === "number" && typeof b === "number") return a - b;
	if (typeof a === "boolean" && typeof b === "boolean") return Number(a) - Number(b);
	return undefined;
}

/** The oracle's instance: plain JavaScript values. */
export const VALUES: Logic<boolean, Primitive> = {
	yes: true,
	no: false,
	and: (a, b) => a && b,
	or: (a, b) => a || b,
	not: (a) => !a,
	isNull: (v) => v === null,
	eq: (a, b) => compare(a, b) === 0,
	lt: (a, b) => (compare(a, b) ?? 0) < 0,
	contains: (text, part) =>
		typeof text === "string" && typeof part === "string" && text.includes(part),
	startsWith: (text, part) =>
		typeof text === "string" && typeof part === "string" && text.startsWith(part),
};

function key(value: Primitive, collation: Collation): Primitive {
	return typeof value === "string" && collation === "ci" ? fold(value) : value;
}

/** The truth table every engine must match. A leaf is true or false, never unknown. */
export function evaluateLeaf(
	value: Primitive | undefined,
	op: Op,
	values: readonly Primitive[],
	collation: Collation = "binary",
): boolean {
	return leaf(
		VALUES,
		op,
		key(value ?? null, collation),
		values.map((x) => key(x, collation)),
	);
}
