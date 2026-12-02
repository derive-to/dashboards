import type { Primitive } from "../types/primitives";

function codePoints(text: string): number[] {
	return Array.from(text, (char) => char.codePointAt(0) ?? 0);
}

/** Code-point order, which is not the order of JavaScript's `<` on strings. */
function compareText(a: string, b: string): number {
	if (a === b) return 0;
	const [x, y] = [codePoints(a), codePoints(b)];
	const at = x.findIndex((point, i) => point !== y[i]);
	if (at === -1) return x.length - y.length;
	return at >= y.length ? 1 : (x[at] ?? 0) - (y[at] ?? 0);
}

/** Negative, zero or positive; undefined when the two values cannot be compared. */
export function compareValues(a: Primitive, b: Primitive): number | undefined {
	if (typeof a === "string" && typeof b === "string") return compareText(a, b);
	if (typeof a === "number" && typeof b === "number") return a - b;
	if (typeof a === "boolean" && typeof b === "boolean") return Number(a) - Number(b);
	return undefined;
}
