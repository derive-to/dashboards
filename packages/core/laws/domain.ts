import type { Primitive } from "../src/index";

/**
 * A small world of values. A law that holds for every combination of these holds for every
 * shape of input the operators can see: null, empty and non-empty text, text that differs
 * only by case, text beyond the basic plane, zero, negative and positive numbers, and both
 * booleans.
 */
export const VALUES_DOMAIN: readonly Primitive[] = [
	null,
	"",
	"a",
	"A",
	"ab",
	"b",
	"￿",
	"\u{1F600}",
	-1,
	0,
	1,
	2,
	true,
	false,
];

/** Every list of 0, 1 or 2 values from the domain. */
export const OPERAND_LISTS: readonly (readonly Primitive[])[] = [
	[],
	...VALUES_DOMAIN.map((x) => [x]),
	...VALUES_DOMAIN.flatMap((x) => VALUES_DOMAIN.map((y) => [x, y])),
];

/** Calls `check` on every combination and reports the first counterexample. */
export function forAll<A, B>(
	as: readonly A[],
	bs: readonly B[],
	check: (a: A, b: B) => boolean,
): { holds: true } | { holds: false; counterexample: [A, B] } {
	for (const a of as) {
		for (const b of bs) {
			if (!check(a, b)) return { holds: false, counterexample: [a, b] };
		}
	}
	return { holds: true };
}
