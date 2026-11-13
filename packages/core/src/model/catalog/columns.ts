import { namedPolicy } from "../../policy/bind";
import { policyBinding } from "../defaults";
import type { DimensionDef, Expr, MeasureDef, Model, PolicyFilter, SourceDef } from "../types";

/** Every physical column an expression reads. */
function exprColumns(expr: Expr): string[] {
	if ("col" in expr) return [expr.col];
	if ("args" in expr) return expr.args.flatMap(exprColumns);
	if ("case" in expr)
		return [
			...expr.case.flatMap((b) => [...exprColumns(b.when.left), ...exprColumns(b.then)]),
			...(expr.else === undefined ? [] : exprColumns(expr.else)),
		];
	return [];
}

function policyColumns(filter: PolicyFilter): string[] {
	if ("all" in filter) return filter.all.flatMap(policyColumns);
	if ("any" in filter) return filter.any.flatMap(policyColumns);
	if ("not" in filter) return policyColumns(filter.not);
	return [filter.column];
}

/** The columns a source's own row policy reads; a via policy reads its parent's instead. */
export function policyColumnsOf(model: Model, def: SourceDef): string[] {
	const policy = policyBinding(def);
	if (typeof policy === "object" && "via" in policy) return [];
	const rules = typeof policy === "string" ? namedPolicy(model, policy) : policy;
	return rules.rules.flatMap((r) => (typeof r.allow === "string" ? [] : policyColumns(r.allow)));
}

/** The columns a dimension reads on its own source. A `ref` reads its join's target instead. */
export function dimensionColumns(dim: DimensionDef): string[] {
	if ("column" in dim) return [dim.column];
	if (dim.kind === "bucket") return [dim.of];
	return dim.kind === "expr" ? exprColumns(dim.expr) : [];
}

export function measureColumns(def: MeasureDef): string[] {
	if (def.kind === "ratio") return [];
	if (def.kind === "count") return def.distinct === undefined ? [] : [def.distinct];
	return typeof def.of === "string" ? [def.of] : exprColumns(def.of);
}
