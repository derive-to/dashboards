import type { Formula } from "./types";

/**
 * Formulas an editor offers by name. Each is an ordinary formula, so a query can change it,
 * and the engine knows no names: share and change are what any formula over `total` and
 * `previous` can say.
 */

const HUNDRED = { lit: 100 } as const;

/** A formula's reference to an entry, and which row it reads. */
export type FormulaRef<R extends string> = Extract<Formula<R>, { ref: R }>;

/** Every reference in a formula, in order. */
export function formulaRefs<R extends string>(node: Formula<R>): FormulaRef<R>[] {
	if ("ref" in node) return [node];
	return "args" in node ? node.args.flatMap((arg) => formulaRefs(arg)) : [];
}

/**
 * The value as a percent of the same value over every row: `ref / total(ref) × 100`. With
 * `of: "bucket"`, of every row of its time bucket instead (a 100% stacked chart).
 */
export function shareOf<R extends string>(ref: R, of: "total" | "bucket" = "total"): Formula<R> {
	return {
		op: "*",
		args: [{ op: "/", args: [{ ref }, { ref, of }] }, HUNDRED],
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
