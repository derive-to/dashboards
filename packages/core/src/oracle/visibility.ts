import { policyBinding, tenantBinding, tenantEntry, tenantKeys } from "../model/defaults";
import type { PolicyFilter } from "../model/types";
import { bindPolicy, grantsNothingYet, namedPolicy } from "../policy/bind";
import type { BoundPolicyFilter } from "../query/compose";
import { principalTenant } from "../types/viewer";
import { type DataRow, joined, type OracleInput, type SourceRow, sourceOf } from "./data";
import { evaluateLeaf } from "./filter";

function policyRows(filter: BoundPolicyFilter | PolicyFilter, row: DataRow): boolean {
	if ("all" in filter) return filter.all.every((part) => policyRows(part, row));
	if ("any" in filter) return filter.any.some((part) => policyRows(part, row));
	if ("not" in filter) return !policyRows(filter.not, row);
	if (!("values" in filter)) return false;
	const cell = row[filter.column] ?? null;
	// Text values (a viewer's) are compared with the cell's text form, as the engine compares
	// a column of any type: "7" matches the integer 7, never "07".
	const textual =
		cell !== null && typeof cell !== "string" && filter.values.every((v) => typeof v === "string");
	return evaluateLeaf(textual ? String(cell) : cell, filter.op, filter.values);
}

/** Through a `via` join the row is visible only if its one parent is. */
function viaParent(input: OracleInput, row: SourceRow, joinName: string, test: Visible): boolean {
	const parents = joined(input, row, joinName);
	return parents.length > 0 && parents.every((parent) => test(input, parent));
}

type Visible = (input: OracleInput, row: SourceRow) => boolean;

/** The row belongs to the principal's tenant. */
export const inTenant: Visible = (input, row) => {
	const tenant = tenantBinding(input.model, sourceOf(input.model, row.source));
	if ("shared" in tenant) return true;
	if ("via" in tenant) return viaParent(input, row, tenant.via, inTenant);
	const values = principalTenant(input.principal);
	return tenantKeys(input.model).every((key) => {
		const column = tenantEntry(tenant.columns, key);
		const value = tenantEntry(values, key);
		return column !== undefined && value !== undefined && row.data[column] === value;
	});
};

/** The principal's row policy allows the row. No rule that applies means no rows. */
export const allowed: Visible = (input, row) => {
	const policy = policyBinding(sourceOf(input.model, row.source));
	if (typeof policy === "object" && "via" in policy) {
		const joins = typeof policy.via === "string" ? [policy.via] : policy.via;
		return joins.every((joinName) => viaParent(input, row, joinName, allowed));
	}
	const rules = typeof policy === "string" ? namedPolicy(input.model, policy) : policy;
	const bound = bindPolicy(rules, input.principal);
	if (bound === "all" || bound === "none") return bound === "all";
	return policyRows(bound, row.data);
};

/**
 * Whether the principal can read any row of a source at all: its policy, or every via parent's,
 * binds to something other than "none". A query on a source it cannot read returns no rows.
 */
export function readable(input: OracleInput, source: string): boolean {
	const policy = policyBinding(sourceOf(input.model, source));
	if (typeof policy === "object" && "via" in policy) {
		const joins = typeof policy.via === "string" ? [policy.via] : policy.via;
		return joins.every((name) =>
			readable(input, sourceOf(input.model, source).joins?.[name]?.to ?? source),
		);
	}
	const rules = typeof policy === "string" ? namedPolicy(input.model, policy) : policy;
	return bindPolicy(rules, input.principal) !== "none" || grantsNothingYet(rules, input.principal);
}
