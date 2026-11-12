import type { Op } from "../query/filter";
import type { Primitive } from "../types/primitives";
import { fold } from "../value/casefold";
import { compareValues } from "../value/compare";
import { type Logic, leaf } from "./logic";

/** How text is compared. `binary` is code-point equality and order. `ci` folds case first. */
export type Collation = "binary" | "ci";

/** The oracle's instance: plain JavaScript values. */
const VALUES: Logic<boolean, Primitive> = {
	yes: true,
	no: false,
	and: (a, b) => a && b,
	or: (a, b) => a || b,
	not: (a) => !a,
	isNull: (v) => v === null,
	eq: (a, b) => compareValues(a, b) === 0,
	lt: (a, b) => (compareValues(a, b) ?? 0) < 0,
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
