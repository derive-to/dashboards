// A second, independent statement of who may read what. It does not import the planner's
// binding (policy/bind, policy/match, engine/access): if one of them is wrong, the two disagree
// and the query fails before it reaches the database.
import { EngineError } from "../error/refusal";
import type { Model, PolicyFilter, PolicyRule, RowPolicy, TenantBinding } from "../model/types";
import type { LockEntry } from "../query/compose";
import type { BoundFilter } from "../query/filter";
import type { SourceName } from "../types/primitives";
import { type Principal, principalTenant, type Viewer } from "../types/viewer";
import { canonical } from "../value/canonical";
import type { AccessPlan, AccessTerm } from "./plan";

export type PlanContext = {
	principal: Principal;
	/** From the store and the request, never from the composed query. */
	expectedLocks: readonly LockEntry<BoundFilter>[];
	expectedRequired: readonly { on: SourceName; filter: BoundFilter }[];
};

const fail = (what: string): never => {
	throw new EngineError("PLAN_ASSERTION", `The plan is missing or changed ${what}.`);
};

function listOf<T extends string>(
	value: T | readonly T[] | undefined,
	fallback: readonly T[],
): readonly T[] {
	if (value === undefined) return fallback;
	return typeof value === "string" ? [value] : value;
}

function applies(rule: PolicyRule, p: Principal): boolean {
	if (!listOf(rule.when?.channel, ["user"]).includes(p.channel)) return false;
	const plain = rule.when?.roles === undefined && rule.when?.attribute === undefined;
	if (p.channel === "server") return plain && rule.name === p.rule;
	return p.channel === "user" ? viewerFits(rule, p.viewer) : plain;
}

function viewerFits(rule: PolicyRule, viewer: Viewer): boolean {
	const roles = rule.when?.roles;
	const attr = rule.when?.attribute;
	const roleOk = roles === undefined || roles.some((r) => (viewer.roles ?? []).includes(r));
	if (attr === undefined) return roleOk;
	return roleOk && listOf(viewer.attributes?.[attr.key], []).some((v) => attr.in.includes(v));
}

function viewerValue(p: Principal, ref: string): readonly string[] {
	if (p.channel !== "user") return [];
	if (ref === "id") return p.viewer.id === "" ? [] : [p.viewer.id];
	if (ref === "roles") return p.viewer.roles ?? [];
	return listOf(p.viewer.attributes?.[ref.replace(/^attributes\./u, "")], []);
}

function bound(filter: PolicyFilter, p: Principal): PolicyFilter | null {
	if ("all" in filter) {
		const all = filter.all.map((f) => bound(f, p));
		return all.every((f): f is PolicyFilter => f !== null) ? { all } : null;
	}
	if ("any" in filter) {
		const any = filter.any.map((f) => bound(f, p));
		return any.every((f): f is PolicyFilter => f !== null) ? { any } : null;
	}
	if ("not" in filter) {
		const inner = bound(filter.not, p);
		return inner === null ? null : { not: inner };
	}
	if ("values" in filter) return filter;
	const values = viewerValue(p, filter.viewer);
	return values.length === 0 ? null : { column: filter.column, op: filter.op, values };
}

function expectedRule(model: Model, policy: string | RowPolicy, p: Principal): unknown {
	const named = (name: string): RowPolicy =>
		name === "all" ? { rules: [{ allow: "all" }] } : (model.policies?.[name] ?? { rules: [] });
	const rules = typeof policy === "string" ? named(policy) : policy;
	const rule = rules.rules.find((r) => applies(r, p));
	if (rule === undefined) return "none";
	if (typeof rule.allow === "string") return rule.allow;
	return bound(rule.allow, p) ?? "none";
}

/**
 * How a source is tied to a tenant, restated here rather than read from model/defaults: no keys
 * is one tenant (shared); with keys, a source tied to none is never read.
 */
function tenantOfSource(model: Model, name: SourceName): TenantBinding {
	const def = model.sources[name] ?? fail(`the source "${name}"`);
	if (def.tenant !== undefined) return def.tenant;
	return (model.tenant?.keys ?? []).length === 0
		? { shared: true }
		: fail(`the tenant of "${name}"`);
}

/** Tenant terms of one reference: its own keys, its via parent's, or the shared marker. */
function checkTenant(
	model: Model,
	name: SourceName,
	terms: readonly AccessTerm[],
	ctx: PlanContext,
): void {
	const tenant = tenantOfSource(model, name);
	if ("shared" in tenant) {
		if (!terms.some((t) => t.kind === "shared")) fail(`the shared marker on "${name}"`);
		return;
	}
	if ("via" in tenant) {
		const link = terms.find((t) => t.kind === "tenant_via" && t.via.join === tenant.via);
		if (link?.kind === "tenant_via")
			checkTenant(model, link.via.parent.source, link.via.parent.terms, ctx);
		else fail(`the tenant via of "${name}"`);
		return;
	}
	for (const key of model.tenant?.keys ?? []) {
		if (!hasTenantKey(terms, { key, column: own(tenant.columns, key), principal: ctx.principal })) {
			fail(`the tenant "${key}" on "${name}"`);
		}
	}
}

/** A tenant record's own entry: a key named `toString` is never the inherited function. */
const own = (record: Readonly<Record<string, string>>, key: string): string | undefined =>
	Object.hasOwn(record, key) ? record[key] : undefined;

function hasTenantKey(
	terms: readonly AccessTerm[],
	want: { key: string; column: string | undefined; principal: Principal },
): boolean {
	const value = own(principalTenant(want.principal), want.key) ?? "";
	return (
		value !== "" &&
		terms.some(
			(t) =>
				t.kind === "tenant" && t.key === want.key && t.column === want.column && t.value === value,
		)
	);
}

function checkPolicy(
	model: Model,
	name: SourceName,
	terms: readonly AccessTerm[],
	ctx: PlanContext,
): void {
	const policy = (model.sources[name] ?? fail(`the source "${name}"`)).policy ?? "all";
	if (typeof policy === "object" && "via" in policy) {
		for (const join of listOf(policy.via, [])) {
			const link = terms.find((t) => t.kind === "policy_via" && t.via.join === join);
			if (link?.kind === "policy_via")
				checkPolicy(model, link.via.parent.source, link.via.parent.terms, ctx);
			else fail(`the policy via "${join}" of "${name}"`);
		}
		return;
	}
	const expected = canonical(expectedRule(model, policy, ctx.principal));
	if (!terms.some((t) => t.kind === "policy" && canonical(t.rule) === expected))
		fail(`the policy of "${name}"`);
}

function checkFilters(
	model: Model,
	name: SourceName,
	terms: readonly AccessTerm[],
	ctx: PlanContext,
): void {
	const has = (origin: string, filter: unknown) =>
		terms.some(
			(t) =>
				t.kind === "filter" && t.origin === origin && canonical(t.filter) === canonical(filter),
		);
	const where = model.sources[name]?.where;
	if (where !== undefined && !has("where", where)) fail(`the where of "${name}"`);
	for (const e of ctx.expectedLocks)
		if (e.on === name && !has("lock", e.filter)) fail(`a lock on "${name}"`);
	for (const e of ctx.expectedRequired)
		if (e.on === name && !has("required", e.filter)) fail(`a required filter on "${name}"`);
}

/**
 * Throws PLAN_ASSERTION unless every source the plan reads carries its tenant, its policy as
 * bound here, its where, and every expected lock and required entry on it; and unless every
 * entry on another source than the fact has its own guard on the fact (rule L2).
 */
export function assertPlan(
	plan: AccessPlan,
	model: Model,
	ctx: PlanContext,
	used: readonly SourceName[],
): void {
	for (const name of used) {
		const ref = plan.refs[name] ?? fail(`the source "${name}"`);
		checkTenant(model, name, ref.terms, ctx);
		checkPolicy(model, name, ref.terms, ctx);
		checkFilters(model, name, ref.terms, ctx);
	}
	const entries = [
		...ctx.expectedLocks.map((e) => ({ ...e, origin: "lock" })),
		...ctx.expectedRequired.map((e) => ({ ...e, origin: "required" })),
	];
	for (const e of entries.filter((x) => x.on !== plan.fact)) {
		const guarded = plan.guards.filter(
			(g) => g.origin === e.origin && g.on === e.on && canonical(g.filter) === canonical(e.filter),
		);
		if (guarded.length === 0) fail(`the guard for a ${e.origin} entry on "${e.on}"`);
	}
}
