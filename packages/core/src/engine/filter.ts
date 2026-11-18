import { EngineError } from "../error/refusal";
import type { BoundPolicyFilter } from "../query/compose";
import type { BoundFilter } from "../query/filter";
import type { SourceName } from "../types/primitives";
import { sourceDef } from "./access";
import { type Build, filterMembers, relation, type Scope, scopeFrom, table } from "./build";
import { leafSql, typeOfValues } from "./leaf";
import { memberSql } from "./members";
import type { AccessTerm, ViaLink } from "./plan";
import { type Fragment, ident, join, sql } from "./sql";

const and = (parts: readonly Fragment[]) =>
	parts.length === 0 ? sql`TRUE` : sql`(${join(parts, sql` AND `)})`;
const or = (parts: readonly Fragment[]) =>
	parts.length === 0 ? sql`FALSE` : sql`(${join(parts, sql` OR `)})`;

/** `some` / `none`: a child row through a one-to-many join, read through its own relation. */
function childSql(
	b: Build,
	scope: Scope,
	node: { join: string; where: BoundFilter },
	negate: boolean,
): Fragment {
	const def = sourceDef(b.model, scope.source).joins?.[node.join];
	if (def?.relationship !== "one_to_many") {
		throw new EngineError("JOIN_UNKNOWN", `There is no join "${node.join}" to many rows.`);
	}
	const alias = `${scope.alias}_${node.join}`;
	const child = scopeFrom(
		b,
		{ source: def.to, alias, relation: relation(b, def.to) },
		filterMembers(node.where),
	);
	const on = def.on.map(
		([local, foreign]) => sql`${ident(alias, foreign)} = ${ident(scope.alias, local)}`,
	);
	const exists = sql`EXISTS (SELECT 1 FROM ${child.from} WHERE ${and(on)} AND ${filterSql(b, child.scope, node.where)})`;
	return negate ? sql`NOT ${exists}` : exists;
}

/** A bound filter on the rows of a scope. Every node is true or false, never unknown. */
export function filterSql(b: Build, scope: Scope, filter: BoundFilter): Fragment {
	if ("all" in filter) return and(filter.all.map((f) => filterSql(b, scope, f)));
	if ("any" in filter) return or(filter.any.map((f) => filterSql(b, scope, f)));
	if ("not" in filter) return sql`NOT ${filterSql(b, scope, filter.not)}`;
	if ("some" in filter) return childSql(b, scope, filter.some, false);
	if ("none" in filter) return childSql(b, scope, filter.none, true);
	return leafSql(b, memberSql(b, scope, filter.member), filter);
}

/** A bound row policy speaks about physical columns. */
function policySql(b: Build, alias: string, filter: BoundPolicyFilter): Fragment {
	if ("all" in filter) return and(filter.all.map((f) => policySql(b, alias, f)));
	if ("any" in filter) return or(filter.any.map((f) => policySql(b, alias, f)));
	if ("not" in filter) return sql`NOT ${policySql(b, alias, filter.not)}`;
	const type = typeOfValues(filter.values);
	const column = ident(alias, filter.column);
	// A policy names a physical column of any type, and viewer values are text ("7" for a serial
	// user id). Text is compared with the column's text form, code point for code point, as a
	// tenant column is: an integer, uuid or text column all answer, and "07" never reads 7.
	const operand = {
		sql: type === "string" ? b.dialect.cast(column, "text") : column,
		type,
		collation: "binary" as const,
	};
	return leafSql(b, operand, filter);
}

/** Through a via: the parent row exists and carries the via's terms. */
function viaSql(b: Build, alias: string, via: ViaLink): Fragment {
	const parent = `${alias}_${via.join}`;
	const on = via.on.map(
		([local, foreign]) => sql`${ident(parent, foreign)} = ${ident(alias, local)}`,
	);
	const terms = written(via.parent.terms).map((t) =>
		termSql(b, { source: via.parent.source, alias: parent }, t),
	);
	return sql`EXISTS (SELECT 1 FROM ${table(b, via.parent.source)} AS ${ident(parent)} WHERE ${and([...on, ...terms])})`;
}

type Via = Extract<AccessTerm, { via: ViaLink }>;
const isVia = (t: AccessTerm): t is Via => t.kind === "tenant_via" || t.kind === "policy_via";
const alwaysTrue = (t: AccessTerm) =>
	t.kind === "shared" || (t.kind === "policy" && t.rule === "all");

/**
 * A plan's terms as SQL writes them: none for a term that is always true (reference data with
 * no tenant, a policy of every row), and one test of the parent per via join. A via reaches at
 * most one parent row (the model's validation and `check` require a join to one row), so the
 * parent passing the tenant and the parent passing the policy are the same row: one EXISTS
 * carries both. The plan itself, which `assertPlan` checks, keeps every term.
 */
function written(terms: readonly AccessTerm[]): AccessTerm[] {
	const kept = terms.filter((t) => !alwaysTrue(t));
	const vias = kept.filter((t): t is Via => isVia(t));
	return kept.flatMap((t): AccessTerm[] => {
		if (!isVia(t)) return [t];
		const same = vias.filter((v) => v.via.join === t.via.join);
		// The first via through a join carries every via's terms through it; the rest are gone.
		if (same[0] !== t) return [];
		const parent = { ...t.via.parent, terms: same.flatMap((v) => v.via.parent.terms) };
		return [{ ...t, via: { ...t.via, parent } }];
	});
}

type Row = { source: SourceName; alias: string };

function termSql(b: Build, row: Row, term: AccessTerm): Fragment {
	switch (term.kind) {
		case "tenant":
			return b.dialect.textIs(ident(row.alias, term.column), term.value);
		case "tenant_via":
		case "policy_via":
			return viaSql(b, row.alias, term.via);
		case "shared":
			return sql`TRUE`;
		case "policy":
			if (term.rule === "all" || term.rule === "none")
				return term.rule === "all" ? sql`TRUE` : sql`FALSE`;
			return policySql(b, row.alias, term.rule);
		case "filter": {
			const scope = { source: row.source, alias: row.alias, joins: new Map<string, string>() };
			return filterSql(b, scope, term.filter);
		}
	}
}

/** The body of a source's visibility relation: every term of its plan reference. */
export function relationBody(b: Build, source: SourceName, alias: string): Fragment {
	const ref = b.plan.refs[source];
	if (ref === undefined)
		throw new EngineError("PLAN_ASSERTION", `The plan has no reference to "${source}".`);
	const members = ref.terms.flatMap((t) => (t.kind === "filter" ? filterMembers(t.filter) : []));
	const own = scopeFrom(b, { source, alias, relation: table(b, source) }, members);
	const terms = written(ref.terms).map((t) =>
		t.kind === "filter" ? filterSql(b, own.scope, t.filter) : termSql(b, { source, alias }, t),
	);
	return sql`SELECT ${ident(alias)}.* FROM ${own.from} WHERE ${and(terms)}`;
}

/** A lock or required entry on another source, on a fact row (rule L2): the row it reaches passes. */
export function guardSql(
	b: Build,
	fact: Scope,
	guard: { on: string; join: string; filter: BoundFilter },
): Fragment {
	const def = sourceDef(b.model, fact.source).joins?.[guard.join];
	if (def === undefined) throw new EngineError("JOIN_UNKNOWN", `There is no join "${guard.join}".`);
	const alias = `g_${guard.join}`;
	const target = scopeFrom(
		b,
		{ source: def.to, alias, relation: relation(b, def.to) },
		filterMembers(guard.filter),
	);
	const on = def.on.map(
		([local, foreign]) => sql`${ident(alias, foreign)} = ${ident(fact.alias, local)}`,
	);
	return sql`EXISTS (SELECT 1 FROM ${target.from} WHERE ${and([...on, filterSql(b, target.scope, guard.filter)])})`;
}
