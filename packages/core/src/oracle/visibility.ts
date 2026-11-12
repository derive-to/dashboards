import type { PolicyFilter, RowPolicy } from "../model/types";
import { bindPolicy } from "../policy/bind";
import type { BoundPolicyFilter } from "../query/compose";
import { principalTenant } from "../types/viewer";
import { type DataRow, joined, type OracleInput, type SourceRow, sourceOf } from "./data";
import { evaluateLeaf } from "./filter";

/** `"all"` on a source means one rule that allows every row, for signed-in users only. */
const ALL_FOR_USERS: RowPolicy = { rules: [{ allow: "all" }] };

function policyRows(filter: BoundPolicyFilter | PolicyFilter, row: DataRow): boolean {
	if ("all" in filter) return filter.all.every((part) => policyRows(part, row));
	if ("any" in filter) return filter.any.some((part) => policyRows(part, row));
	if ("not" in filter) return !policyRows(filter.not, row);
	if (!("values" in filter)) return false;
	return evaluateLeaf(row[filter.column] ?? null, filter.op, filter.values);
}

/** Through a `via` join the row is visible only if its one parent is. */
function viaParent(input: OracleInput, row: SourceRow, joinName: string, test: Visible): boolean {
	const parents = joined(input, row, joinName);
	return parents.length > 0 && parents.every((parent) => test(input, parent));
}

type Visible = (input: OracleInput, row: SourceRow) => boolean;

/** The row belongs to the principal's tenant. */
export const inTenant: Visible = (input, row) => {
	const tenant = sourceOf(input.model, row.source).tenant;
	if ("shared" in tenant) return true;
	if ("via" in tenant) return viaParent(input, row, tenant.via, inTenant);
	const values = principalTenant(input.principal);
	return input.model.tenant.keys.every((key) => {
		const column = tenant.columns[key];
		return column !== undefined && values[key] !== undefined && row.data[column] === values[key];
	});
};

function resolvePolicy(input: OracleInput, name: string): RowPolicy {
	if (name === "all") return ALL_FOR_USERS;
	return input.model.policies?.[name] ?? { rules: [] };
}

/** The principal's row policy allows the row. No rule that applies means no rows. */
export const allowed: Visible = (input, row) => {
	const policy = sourceOf(input.model, row.source).policy;
	if (typeof policy === "object" && "via" in policy) {
		const joins = typeof policy.via === "string" ? [policy.via] : policy.via;
		return joins.every((joinName) => viaParent(input, row, joinName, allowed));
	}
	const rules = typeof policy === "string" ? resolvePolicy(input, policy) : policy;
	const bound = bindPolicy(rules, input.principal);
	if (bound === "all" || bound === "none") return bound === "all";
	return policyRows(bound, row.data);
};
