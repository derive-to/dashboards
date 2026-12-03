import { namedPolicy } from "../../policy/bind";
import { policyBinding } from "../defaults";
import type { Model, PolicyFilter, SourceDef } from "../types";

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
