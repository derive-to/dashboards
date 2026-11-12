import type { Issue } from "../../types/primitives";
import type { Expr, SourceDef } from "../types";
import { issue, type Path } from "./issues";

export type LinearTerm = { coefficient: number; column: string };

function wholeNumber(expr: Expr): number | undefined {
	return "lit" in expr && typeof expr.lit === "number" && Number.isInteger(expr.lit)
		? expr.lit
		: undefined;
}

function scale(terms: readonly LinearTerm[] | undefined, by: number): LinearTerm[] | undefined {
	return terms?.map((t) => ({ coefficient: t.coefficient * by, column: t.column }));
}

/**
 * Reads an expression as c1*x1 + c2*x2 + ... with whole-number coefficients. Returns
 * undefined when it is anything else.
 */
export function linearTerms(expr: Expr): LinearTerm[] | undefined {
	if ("col" in expr) return [{ coefficient: 1, column: expr.col }];
	if (!("op" in expr)) return undefined;
	const [left, right] = expr.args;
	if (expr.op === "*") {
		const leftNumber = wholeNumber(left);
		if (leftNumber !== undefined) return scale(linearTerms(right), leftNumber);
		const rightNumber = wholeNumber(right);
		return rightNumber === undefined ? undefined : scale(linearTerms(left), rightNumber);
	}
	const a = linearTerms(left);
	const b = scale(linearTerms(right), expr.op === "+" ? 1 : -1);
	return a && b ? [...a, ...b] : undefined;
}

function timeDimensionIssues(source: SourceDef, name: string, path: Path): Issue[] {
	const dim = source.dimensions[name];
	if (!dim)
		return [issue("EXPR_DIMENSION_UNKNOWN", path, `There is no dimension named "${name}".`)];
	if (dim.kind === "time") return [];
	return [issue("EXPR_DIMENSION_NOT_TIME", path, `"${name}" is not a time dimension.`)];
}

/** Every dimension an expression names must exist and, where time is needed, be a time dimension. */
export function exprIssues(source: SourceDef, expr: Expr, path: Path): Issue[] {
	const recurse = (child: Expr, ...more: (string | number)[]) =>
		exprIssues(source, child, [...path, ...more]);
	if ("col" in expr || "lit" in expr) return [];
	if ("op" in expr)
		return [...recurse(expr.args[0], "args", 0), ...recurse(expr.args[1], "args", 1)];
	if ("fn" in expr) return expr.args.flatMap((arg, i) => recurse(arg, "args", i));
	if ("case" in expr) {
		return [
			...expr.case.flatMap((branch, i) => [
				...recurse(branch.when.left, "case", i, "when", "left"),
				...recurse(branch.then, "case", i, "then"),
			]),
			...(expr.else ? recurse(expr.else, "else") : []),
		];
	}
	const names = "datePart" in expr ? [expr.of] : [expr.elapsed.start, expr.elapsed.end];
	return names.flatMap((name) => timeDimensionIssues(source, name, path));
}

/** The linear terms of an exact measure's `of`: one column is the single term `1 * column`. */
export function exprLinearTerms(of: string | Expr): LinearTerm[] {
	if (typeof of === "string") return [{ coefficient: 1, column: of }];
	return linearTerms(of) ?? [];
}
