import { EngineError } from "../error/refusal";
import { joinSteps, resolveDimension } from "../model/member";
import type { JoinDef, Model } from "../model/types";
import type { BoundFilter } from "../query/filter";
import type { Calendar } from "../query/types";
import type { SourceName } from "../types/primitives";
import { sourceDef } from "./access";
import type { Dialect } from "./dialect";
import type { AccessPlan } from "./plan";
import { type Fragment, ident, join, keyword, sql } from "./sql";

/**
 * One statement being built. Each source is read only through its visibility relation, a
 * CTE built from the plan's terms; `relations` keeps them in the order they depend on each other.
 */
export type Build = {
	model: Model;
	dialect: Dialect;
	calendar: Calendar;
	plan: AccessPlan;
	relations: Map<SourceName, { name: Fragment; body: Fragment }>;
	building: Set<SourceName>;
	sources: Set<SourceName>;
	/** Renders a source's access terms; set by the statement module to break the import cycle. */
	terms: (b: Build, source: SourceName, alias: string) => Fragment;
};

type Joined = { local: string; step: JoinDef; alias: string; match: string };
export type Scope = { source: SourceName; alias: string; parents: ReadonlyMap<string, Joined> };

function memberSteps(model: Model, source: string, id: string) {
	const resolved = resolveDimension(model, source, id);
	if (!resolved)
		throw new EngineError("MEMBER_UNKNOWN", `"${id}" is not a dimension of "${source}".`);
	const { dimension, join: role } = resolved;
	const path = role === undefined ? [] : joinSteps(model.sources, source, role);
	if (!path) throw new EngineError("JOIN_UNKNOWN", `There is no join "${role}" to one row.`);
	if (dimension.kind !== "ref") return path;
	const label = joinSteps(model.sources, resolved.source, dimension.join);
	if (!label) throw new EngineError("JOIN_UNKNOWN", `Missing label join "${dimension.join}".`);
	return [...path, ...label];
}

/** The member ids a filter reads on its own row; some and none read child rows, in their own scope. */
export function filterMembers(filter: BoundFilter | undefined): string[] {
	if (filter === undefined) return [];
	if ("all" in filter) return filter.all.flatMap(filterMembers);
	if ("any" in filter) return filter.any.flatMap(filterMembers);
	if ("not" in filter) return filterMembers(filter.not);
	if ("some" in filter || "none" in filter) return [];
	return [filter.member];
}

/** The visibility relation of a source, built on first use. */
export function relation(b: Build, source: SourceName): Fragment {
	const defined = b.relations.get(source);
	if (defined) return defined.name;
	if (b.building.has(source)) {
		throw new EngineError(
			"PLAN_ASSERTION",
			`Sources reach each other in a loop through "${source}".`,
		);
	}
	b.building.add(source);
	const body = b.terms(b, source, "s");
	b.building.delete(source);
	const name = ident(`dd:${b.relations.size}`);
	b.relations.set(source, { name, body });
	return name;
}

/** `FROM relation alias` plus a LEFT JOIN to each needed target's visibility relation. */
export function scopeFrom(
	b: Build,
	from: { source: SourceName; alias: string; relation: Fragment },
	members: readonly string[],
): { scope: Scope; from: Fragment } {
	const parents = new Map<string, Joined>();
	const parts: Fragment[] = [sql`${from.relation} AS ${ident(from.alias)}`];
	const used: Joined[] = [];
	function reach(local: string, step: JoinDef) {
		const shared = used.find((j) => j.local === local && j.step === step);
		if (shared) return shared;
		const match = step.on[0]?.[1];
		if (match === undefined)
			throw new EngineError("JOIN_UNKNOWN", `Missing join columns for "${step.to}".`);
		const alias = `${from.alias}_${used.length}`;
		const on = joinConditions(b.dialect, step.on, local, alias);
		parts.push(
			sql`LEFT JOIN ${relation(b, step.to)} AS ${ident(alias)} ON ${join(on, sql` AND `)}`,
		);
		const parent = { local, step, alias, match };
		used.push(parent);
		return parent;
	}
	for (const id of new Set(members)) {
		let owner: Joined | undefined;
		for (const step of memberSteps(b.model, from.source, id)) {
			owner = reach(owner?.alias ?? from.alias, step);
		}
		if (owner) parents.set(id, owner);
	}
	return { scope: { source: from.source, alias: from.alias, parents }, from: join(parts, sql` `) };
}

/** Each pair of physical join columns, including joins used by access rules. */
export function joinConditions(
	dialect: Dialect,
	pairs: readonly (readonly [string, string])[],
	local: string,
	foreign: string,
): Fragment[] {
	return pairs.map(([a, b]) => {
		const left = ident(foreign, b);
		const right = ident(local, a);
		return dialect.joinEqual?.(left, right) ?? sql`${left} = ${right}`;
	});
}

/** The physical table of a source. */
export function table(b: Build, source: SourceName): Fragment {
	b.sources.add(source);
	const def = sourceDef(b.model, source);
	// A source of the host's own sql is read as a subquery, its text as written: model code, never input.
	if (def.sql !== undefined)
		return sql`(${keyword(def.sql.trim().replace(/;$/u, ""))}
)`;
	return def.schema === undefined
		? ident(def.table ?? source)
		: ident(def.schema, def.table ?? source);
}

/** `WITH` and every relation the statement used, in dependency order. */
export function withClause(b: Build): Fragment {
	const ctes = [...b.relations.values()].map(
		({ name, body }) => sql`${name} AS NOT MATERIALIZED (${body})`,
	);
	return ctes.length === 0 ? sql`` : sql`WITH ${join(ctes)} `;
}
