import type { DbSchema, Model, SourceDef, Sql } from "@derive-to/dashboards-core";
import { sourceOf } from "../starters/model";

/** A tenant no row can belong to: every source must read nothing for it. */
// A tenant value no row has: shaped like a uuid, so a uuid column (which introspects as text)
// takes it as well as a text one.
const NOBODY = "00000000-0000-0000-0000-000000000000";
const quote = (id: string) => `"${id.replaceAll('"', '""')}"`;

/** A source's relation in FROM: its table (with its schema), or its own sql as a subquery. */
const relation = (name: string, def: SourceDef) =>
	def.sql === undefined
		? [def.schema, def.table ?? name]
				.filter((p) => p !== undefined)
				.map((p) => quote(p))
				.join(".")
		: `(${def.sql})`;

/** The way from a source to the columns that name its tenant: the joins walked, in order. */
export type Path = { joins: string[]; columns: Record<string, string> };

/** The joins a source's `via` goes through to a source tied by its own columns; none when shared or circular. */
export function pathOf(model: Model, name: string, seen: readonly string[] = []): Path | undefined {
	const tenant = bindingOf(model, name, seen);
	if (tenant === undefined) return undefined;
	if ("columns" in tenant) return { joins: [], columns: tenant.columns };
	const rest = viaPath(model, model.sources[name]?.joins?.[tenant.via]?.to, [...seen, name]);
	return rest === undefined ? undefined : { ...rest, joins: [tenant.via, ...rest.joins] };
}

/** How a source is tied to its tenant, unless it is shared or already on the way. */
function bindingOf(model: Model, name: string, seen: readonly string[]) {
	const tenant = seen.includes(name) ? undefined : model.sources[name]?.tenant;
	return tenant === undefined || "shared" in tenant ? undefined : tenant;
}

/** The path from the source a join reaches. */
const viaPath = (model: Model, to: string | undefined, seen: readonly string[]) =>
	to === undefined ? undefined : pathOf(model, to, seen);

/** The sources a path passes through, the source itself first. */
function chainOf(model: Model, name: string, path: Path): string[] {
	const chain = [name];
	for (const join of path.joins) {
		const at = chain.at(-1) ?? name;
		chain.push(model.sources[at]?.joins?.[join]?.to ?? at);
	}
	return chain;
}

/**
 * Whether the library should read every row of the tenant for a source: true when no source on
 * its way has a row policy of its own or an always-applied `where`. Otherwise it may read fewer, never more.
 */
export function readsWholeTenant(model: Model, name: string, path: Path): boolean {
	return chainOf(model, name, path).every((n) => {
		const def = model.sources[n];
		const policy = def?.policy;
		const open =
			policy === undefined || policy === "all" || (typeof policy === "object" && "via" in policy);
		return def?.where === undefined && open;
	});
}

/** Whether a source's own table has every one of `columns`. */
function hasColumns(schema: DbSchema, name: string, def: SourceDef, columns: readonly string[]) {
	const table = schema.tables.find(
		(t) => t.name === (def.table ?? name) && (def.schema === undefined || t.schema === def.schema),
	);
	return columns.every((c) => table?.columns.some((col) => col.name === c) === true);
}

/**
 * A second way from a source to its tenant, when it has one: tied by its own columns but also
 * joined to a source that is tied, or tied through a join but holding the tenant's columns
 * itself. Both ways must name the same rows; when they do not, the data or the model is wrong.
 */
export function otherPath(
	schema: DbSchema,
	model: Model,
	name: string,
	path: Path,
): Path | undefined {
	const def = sourceOf(model, name);
	if (def.sql !== undefined) return undefined;
	if (path.joins.length > 0)
		return hasColumns(schema, name, def, Object.values(path.columns))
			? { joins: [], columns: path.columns }
			: undefined;
	for (const [join, j] of Object.entries(def.joins ?? {})) {
		const to = j.to === name ? undefined : pathOf(model, j.to);
		const way = to === undefined ? undefined : { ...to, joins: [join, ...to.joins] };
		// Only a way every row has: a nullable link leaves rows with no tenant that way, which
		// says nothing about whether the two ways agree.
		if (way !== undefined && required(schema, model, name, way)) return way;
	}
	return undefined;
}

/** The sources a path walks through and the join it takes from each, in order. */
function hops(model: Model, name: string, path: Path): { from: string; join: string }[] {
	const out: { from: string; join: string }[] = [];
	let current = name;
	for (const join of path.joins) {
		out.push({ from: current, join });
		current = model.sources[current]?.joins?.[join]?.to ?? current;
	}
	return out;
}

/** Whether every link along a path is a NOT NULL column, so every row reaches the tenant. */
function required(schema: DbSchema, model: Model, name: string, path: Path): boolean {
	return hops(model, name, path).every(({ from, join }) => {
		const def = model.sources[from];
		const table = schema.tables.find((t) => t.name === (def?.table ?? from));
		const on = def?.joins?.[join]?.on ?? [];
		return (
			on.length > 0 &&
			on.every(([l]) => table?.columns.some((c) => c.name === l && !c.nullable) === true)
		);
	});
}

/**
 * A tenant value no row has, one per key, in the type of the column that holds it: a string
 * compared with an integer column fails instead of matching nothing.
 */
export function nobodyFor(schema: DbSchema, model: Model): Record<string, string> {
	const byKey = (key: string): string => {
		for (const [name, def] of Object.entries(model.sources)) {
			const tenant = def.tenant;
			const column = tenant !== undefined && "columns" in tenant ? tenant.columns[key] : undefined;
			const type = schema.tables
				.find((t) => t.name === (def.table ?? name))
				?.columns.find((c) => c.name === column)?.type;
			if (type === "integer" || type === "bigint") return "-2147483000";
			if (type !== undefined) return NOBODY;
		}
		return NOBODY;
	};
	return Object.fromEntries((model.tenant?.keys ?? []).map((k) => [k, byKey(k)]));
}

/** The FROM clause of a path: the source, then each join walked, aliased a0, a1, … */
function fromOf(model: Model, name: string, path: Path): string {
	let current = name;
	let from = `${relation(name, sourceOf(model, name))} AS a0`;
	for (const [i, join] of path.joins.entries()) {
		const def = sourceOf(model, current).joins?.[join];
		if (def === undefined) throw new Error(`${current} has no join ${join}.`);
		const on = def.on.map(([l, r]) => `a${String(i)}.${quote(l)} = a${String(i + 1)}.${quote(r)}`);
		from += ` JOIN ${relation(def.to, sourceOf(model, def.to))} AS a${String(i + 1)} ON ${on.join(" AND ")}`;
		current = def.to;
	}
	return from;
}

/** Rows of a source whose tenant is `values`, counted by hand along `path`. */
export function handCount(
	model: Model,
	name: string,
	path: Path,
	values: Record<string, string>,
): Sql {
	const last = `a${String(path.joins.length)}`;
	const keys = Object.keys(path.columns);
	const where = keys.map((k, i) => `${last}.${quote(path.columns[k] ?? k)} = $${String(i + 1)}`);
	return {
		text: `SELECT count(*) FROM ${fromOf(model, name, path)} WHERE ${where.join(" AND ")}`,
		params: keys.map((k) => values[k] ?? NOBODY),
	};
}

/** The SQL that finds the two tenants with the most rows in a source tied by its own columns, and their keys. */
export function busiestTenants(model: Model): { sql: Sql; keys: string[] } | undefined {
	for (const [name, def] of Object.entries(model.sources)) {
		const tenant = def.tenant;
		if (tenant === undefined || !("columns" in tenant)) continue;
		const keys = Object.keys(tenant.columns);
		const cols = keys.map((k) => quote(tenant.columns[k] ?? k));
		const text = `SELECT ${cols.join(", ")} FROM ${relation(name, def)} AS a0 WHERE ${cols.map((c) => `${c} IS NOT NULL`).join(" AND ")} GROUP BY ${cols.join(", ")} ORDER BY count(*) DESC LIMIT 2`;
		return { sql: { text, params: [] }, keys };
	}
	return undefined;
}
