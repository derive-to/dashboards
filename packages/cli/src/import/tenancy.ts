import type { SourceDef } from "@derive-to/dashboards-core";
import { ONE_TENANT_NOTE } from "../propose";

type Columns = ReadonlyMap<string, ReadonlySet<string> | undefined>;

/** Sources tied by their own columns: those the database shows have them, or, with no catalog, every one (named for a person to confirm). */
function byColumns(
	sources: Record<string, SourceDef>,
	columns: Columns,
	wanted: readonly string[],
	notes: string[],
): Set<string> {
	const tied = new Set<string>();
	for (const name of Object.keys(sources)) {
		const known = columns.get(name);
		if (known === undefined)
			notes.push(
				`${name}: tied to the tenant by ${wanted.join(", ")}, which the import cannot see in the database. Confirm it has them; check will say.`,
			);
		if (known === undefined || wanted.every((c) => known.has(c))) tied.add(name);
	}
	return tied;
}

/** Sources tied through a join to a tied source, until no more are: the join each goes through. */
function byJoins(sources: Record<string, SourceDef>, tied: ReadonlySet<string>) {
	const via = new Map<string, string>();
	const reached = (name: string) => tied.has(name) || via.has(name);
	for (let changed = true; changed; ) {
		changed = false;
		for (const [name, def] of Object.entries(sources)) {
			const join = reached(name)
				? undefined
				: Object.entries(def.joins ?? {}).find(([, j]) => reached(j.to));
			if (join !== undefined) {
				via.set(name, join[0]);
				changed = true;
			}
		}
	}
	return via;
}

/** A source without the joins to sources that were left out, each named. */
function withoutJoins(name: string, def: SourceDef, kept: ReadonlySet<string>, notes: string[]) {
	const joins = Object.entries(def.joins ?? {});
	const keep = joins.filter(([, j]) => kept.has(j.to));
	for (const [join, j] of joins)
		if (!kept.has(j.to))
			notes.push(`Not imported: the join ${name}.${join}, to ${j.to}, which is left out.`);
	const { joins: _all, ...rest } = def;
	return keep.length === 0 ? rest : { ...rest, joins: Object.fromEntries(keep) };
}

/**
 * Each source tied to the tenant as `init` ties tables: by its own columns (every row open to
 * the tenant, named to confirm), else through a join to a source that is. A source with no way
 * to the tenant is left out and named. With no tenant, an app of one tenant.
 */
export function tieToTenant(
	sources: Record<string, SourceDef>,
	columns: Columns,
	tenant: Record<string, string>,
	notes: string[],
): Record<string, SourceDef> {
	if (Object.keys(tenant).length === 0) {
		notes.push(ONE_TENANT_NOTE);
		return sources;
	}
	const wanted = Object.values(tenant);
	const own = byColumns(sources, columns, wanted, notes);
	const via = byJoins(sources, own);
	const kept = new Set([...own, ...via.keys()]);
	const out: Record<string, SourceDef> = {};
	for (const [name, def] of Object.entries(sources)) {
		const join = via.get(name);
		if (!kept.has(name)) {
			notes.push(
				`Not imported: ${name}, which has no ${wanted.join(", ")} and no join to a source that does.`,
			);
			continue;
		}
		const access =
			join === undefined
				? { tenant: { columns: tenant }, policy: "all" as const }
				: { tenant: { via: join }, policy: { via: join } };
		if (join === undefined)
			notes.push(
				`${name}: every viewer in the tenant reads every row. Confirm, or give it a policy.`,
			);
		out[name] = { ...withoutJoins(name, def, kept, notes), ...access };
	}
	return out;
}
