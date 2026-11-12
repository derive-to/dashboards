import type { Formula } from "./types";

/**
 * Formulas an editor offers by name. Each is an ordinary formula, so a query can change it,
 * and the engine knows no names: share and change are what any formula over `total` and
 * `previous` can say.
 */

const HUNDRED = { lit: 100 } as const;

/** The value as a percent of the same value over every row: `ref / total(ref) × 100`. */
export function shareOf<R extends string>(ref: R): Formula<R> {
	return {
		op: "*",
		args: [{ op: "/", args: [{ ref }, { ref, of: "total" }] }, HUNDRED],
	};
}

/**
 * The percent change from the comparison period: `(ref − previous) / |previous| × 100`. For a
 * value that is itself a percent, the change in points is `ref − previous`, written as such.
 */
export function changeOf<R extends string>(ref: R): Formula<R> {
	const previous = { ref, of: "previous" } as const;
	return {
		op: "*",
		args: [
			{
				op: "/",
				args: [
					{ op: "-", args: [{ ref }, previous] },
					{ op: "abs", args: [previous] },
				],
			},
			HUNDRED,
		],
	};
}
