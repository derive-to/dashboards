import { EngineError } from "../error/refusal";
import { policyBinding, tenantBinding, tenantEntry, tenantKeys } from "../model/defaults";
import type { Model, SourceDef } from "../model/types";
import { bindPolicy, grantsNothingYet, namedPolicy } from "../policy/bind";
import type { LockEntry } from "../query/compose";
import { type BoundFilter, isBound } from "../query/filter";
import type { SourceName } from "../types/primitives";
import { type Principal, principalTenant } from "../types/viewer";
import type { AccessPlan, AccessTerm, Guard, SourceRef, ViaLink } from "./plan";

export type AccessInput = {
	model: Model;
	principal: Principal;
	locks: readonly LockEntry<BoundFilter>[];
	required: readonly { on: SourceName; filter: BoundFilter }[];
};

export function sourceDef(model: Model, name: SourceName): SourceDef {
	const source = model.sources[name];
	if (source === undefined)
		throw new EngineError("SOURCE_UNKNOWN", `There is no source "${name}".`);
	return source;
}

function bareRef(model: Model, name: SourceName, terms: readonly AccessTerm[]): SourceRef {
	const def = sourceDef(model, name);
	return {
		source: name,
		table: def.table ?? `sql:${name}`,
		...(def.schema === undefined ? {} : { schema: def.schema }),
		terms,
	};
}

function via(input: AccessInput, name: SourceName, join: string, terms: TermsOf): ViaLink {
	const def = sourceDef(input.model, name).joins?.[join];
	if (def === undefined) throw new EngineError("JOIN_UNKNOWN", `There is no join "${join}".`);
	return { join, on: def.on, parent: bareRef(input.model, def.to, terms(input, def.to)) };
}

type TermsOf = (input: AccessInput, name: SourceName) => AccessTerm[];

const tenantTerms: TermsOf = (input, name) => {
	const tenant = tenantBinding(input.model, sourceDef(input.model, name));
	if ("shared" in tenant) return [{ kind: "shared" }];
	if ("via" in tenant)
		return [{ kind: "tenant_via", via: via(input, name, tenant.via, tenantTerms) }];
	const values = principalTenant(input.principal);
	return tenantKeys(input.model).map((key) => ({
		kind: "tenant",
		key,
		column: tenantEntry(tenant.columns, key) ?? "",
		value: tenantEntry(values, key) ?? "",
	}));
};

const policyTerms: TermsOf = (input, name) => {
	const policy = policyBinding(sourceDef(input.model, name));
	if (typeof policy === "object" && "via" in policy) {
		const joins = typeof policy.via === "string" ? [policy.via] : policy.via;
		return joins.map((join) => ({ kind: "policy_via", via: via(input, name, join, policyTerms) }));
	}
	const rules = typeof policy === "string" ? namedPolicy(input.model, policy) : policy;
	const rule = bindPolicy(rules, input.principal);
	const empty = rule === "none" && grantsNothingYet(rules, input.principal);
	return [{ kind: "policy", rule, ...(empty ? { nothingYet: true as const } : {}) }];
};

function whereTerms(model: Model, name: SourceName): AccessTerm[] {
	const where = sourceDef(model, name).where;
	if (where === undefined) return [];
	if (!isBound(where)) {
		throw new EngineError("MODEL_FILTER_NOT_BOUND", `The where of "${name}" is not bound.`);
	}
	return [{ kind: "filter", origin: "where", filter: where }];
}

/** Every term a reference to `name` carries: tenant, policy, where, locks and required on it. */
function sourceRef(input: AccessInput, name: SourceName): SourceRef {
	const entries = (
		origin: "lock" | "required",
		list: readonly { on: string; filter: BoundFilter }[],
	) =>
		list
			.filter((e) => e.on === name)
			.map((e): AccessTerm => ({ kind: "filter", origin, filter: e.filter }));
	return bareRef(input.model, name, [
		...tenantTerms(input, name),
		...policyTerms(input, name),
		...whereTerms(input.model, name),
		...entries("lock", input.locks),
		...entries("required", input.required),
	]);
}

/** The fact's join that decides an entry on another source: the named one, or the only one. */
function guardJoin(
	model: Model,
	fact: SourceName,
	entry: { on: string; through?: string },
): string {
	const joins = sourceDef(model, fact).joins ?? {};
	if (entry.through !== undefined) {
		if (joins[entry.through] === undefined) {
			throw new EngineError("JOIN_UNKNOWN", `There is no join "${entry.through}".`);
		}
		return entry.through;
	}
	const toOne = Object.entries(joins).filter(
		([, j]) => j.to === entry.on && j.relationship !== "one_to_many",
	);
	const [only, ...more] = toOne;
	if (only === undefined || more.length > 0) {
		throw new EngineError(
			"LOCK_NOT_APPLICABLE",
			`A lock on "${entry.on}" cannot be applied to "${fact}".`,
		);
	}
	return only[0];
}

/** Every source bound for this principal, and the L2 guards for entries off the fact. */
export function planAccess(input: AccessInput, fact: SourceName): AccessPlan {
	sourceDef(input.model, fact);
	const refs = Object.fromEntries(
		Object.keys(input.model.sources).map((name) => [name, sourceRef(input, name)]),
	);
	return { fact, refs, guards: guardsFor(input, fact) };
}

export function guardsFor(
	input: Pick<AccessInput, "model" | "locks" | "required">,
	fact: SourceName,
) {
	const tagged = [
		...input.locks.map((e) => ({ ...e, origin: "lock" as const })),
		...input.required.map((e) => ({ ...e, origin: "required" as const })),
	];
	return tagged
		.filter((e) => e.on !== fact)
		.map(
			(e): Guard => ({
				origin: e.origin,
				on: e.on,
				join: guardJoin(input.model, fact, e),
				filter: e.filter,
			}),
		);
}
