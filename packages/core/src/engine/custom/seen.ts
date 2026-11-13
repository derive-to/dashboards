import { EngineError } from "../../error/refusal";
import type { Model } from "../../model/types";
import type { BoundPolicyFilter } from "../../query/compose";
import type { BoundFilter } from "../../query/filter";
import type { SourceName } from "../../types/primitives";
import { sourceDef } from "../access";
import type { AccessPlan, AccessTerm } from "../plan";
import { fieldOf, joinOf } from "./fields";
import type { ReadFilter } from "./request";

const TRUE: ReadFilter = { all: [] };
const FALSE: ReadFilter = { any: [] };

/**
 * What binding a custom request's filters reads: the model and the access plan `assertPlan`
 * checks. `touched` collects every source whose rows a filter reaches, as a SQL statement's
 * relations do; `building` refuses sources that reach each other in a loop.
 */
export type Binding = {
	model: Model;
	plan: AccessPlan;
	touched: Set<SourceName>;
	building: SourceName[];
};

export const binding = (model: Model, plan: AccessPlan): Binding => ({
	model,
	plan,
	touched: new Set(),
	building: [],
});

function policyFilter(filter: BoundPolicyFilter): ReadFilter {
	if ("all" in filter) return { all: filter.all.map(policyFilter) };
	if ("any" in filter) return { any: filter.any.map(policyFilter) };
	if ("not" in filter) return { not: policyFilter(filter.not) };
	return { column: filter.column, op: filter.op, values: filter.values };
}

/** One term of a source's plan reference, on a row of that source. */
function term(at: Binding, source: SourceName, t: AccessTerm): ReadFilter {
	switch (t.kind) {
		case "tenant":
			return { column: t.column, op: "equals", values: [t.value] };
		case "tenant_via":
		case "policy_via": {
			const join = joinOf(at.model, source, t.via.join);
			const parent = t.via.parent.terms.map((p) => term(at, join.to, p));
			return { exists: { join, where: { all: parent } } };
		}
		case "shared":
			return TRUE;
		case "policy":
			if (t.rule === "all" || t.rule === "none") return t.rule === "all" ? TRUE : FALSE;
			return policyFilter(t.rule);
		case "filter":
			return boundFilter(at, source, t.filter);
	}
}

/** The filter a row of `source` passes to be seen through any join: every term of its plan. */
export function seen(at: Binding, source: SourceName): ReadFilter {
	const ref = at.plan.refs[source];
	if (ref === undefined)
		throw new EngineError("PLAN_ASSERTION", `The plan has no reference to "${source}".`);
	if (at.building.includes(source))
		throw new EngineError(
			"PLAN_ASSERTION",
			`Sources reach each other in a loop through "${source}".`,
		);
	at.building.push(source);
	at.touched.add(source);
	const all = ref.terms.map((t) => term(at, source, t));
	at.building.pop();
	return { all };
}

/** `some` / `none`: a seen child row through a one-to-many join passes the filter. */
function childFilter(
	at: Binding,
	source: SourceName,
	node: { join: string; where: BoundFilter },
): ReadFilter {
	if (sourceDef(at.model, source).joins?.[node.join]?.relationship !== "one_to_many")
		throw new EngineError("JOIN_UNKNOWN", `There is no join "${node.join}" to many rows.`);
	const join = joinOf(at.model, source, node.join);
	return {
		exists: { join, where: { all: [seen(at, join.to), boundFilter(at, join.to, node.where)] } },
	};
}

/** A bound filter on rows of `source`. */
export function boundFilter(at: Binding, source: SourceName, f: BoundFilter): ReadFilter {
	if ("all" in f) return { all: f.all.map((x) => boundFilter(at, source, x)) };
	if ("any" in f) return { any: f.any.map((x) => boundFilter(at, source, x)) };
	if ("not" in f) return { not: boundFilter(at, source, f.not) };
	if ("some" in f) return childFilter(at, source, f.some);
	if ("none" in f) return { not: childFilter(at, source, f.none) };
	const field = fieldOf(at.model, (s) => seen(at, s), source, f.member);
	return { field, op: f.op, values: f.values };
}
