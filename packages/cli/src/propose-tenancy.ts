import type { SourceDef } from "@derive-to/dashboards-core";
import type { Draft } from "./propose";

/**
 * The table a tenant is a row of: the one the tenant column's foreign keys point at most. With
 * more than one tenant key, or none pointing anywhere, there is none.
 */
function rootOf(
	drafts: ReadonlyMap<string, Draft>,
	tenant: Record<string, string>,
): string | undefined {
	const [column, ...more] = Object.values(tenant);
	if (column === undefined || more.length > 0) return undefined;
	const counts = new Map<string, number>();
	for (const d of drafts.values())
		for (const fk of d.table.foreignKeys)
			if (fk.columns.length === 1 && fk.columns[0] === column)
				counts.set(fk.references.table, (counts.get(fk.references.table) ?? 0) + 1);
	return [...counts].toSorted((a, b) => b[1] - a[1])[0]?.[0];
}

type Tied = Map<string, SourceDef["tenant"]>;

/** The tenant's own table, tied by its single key column when it lacks the tenant column itself. */
function tieRoot(drafts: ReadonlyMap<string, Draft>, tenant: Record<string, string>, tied: Tied) {
	const root = rootOf(drafts, tenant);
	const key = Object.keys(tenant)[0];
	const columns = root === undefined ? [] : (drafts.get(root)?.key ?? []);
	const [only] = columns;
	if (
		root === undefined ||
		key === undefined ||
		only === undefined ||
		columns.length > 1 ||
		tied.has(root)
	)
		return;
	tied.set(root, { columns: { [key]: only } });
}

/** Each untied table through a join to a tied one, a required join first, until none is left to tie. */
function tieByJoins(drafts: ReadonlyMap<string, Draft>, tied: Tied) {
	for (let changed = true; changed; ) {
		changed = false;
		for (const [name, d] of drafts) {
			if (tied.has(name)) continue;
			const parent =
				d.joins.find((j) => j.required && tied.has(j.to)) ?? d.joins.find((j) => tied.has(j.to));
			if (parent === undefined) continue;
			tied.set(name, { via: parent.name });
			changed = true;
		}
	}
}

/**
 * How each table is tied to a tenant: its own columns; the tenant's own table by its key (a
 * Team row is its own team, never reached through a Brand); else through a join to a table that
 * is tied, a required one first.
 */
export function tenancy(drafts: ReadonlyMap<string, Draft>, tenant: Record<string, string>): Tied {
	const tied: Tied = new Map();
	for (const [name, d] of drafts)
		if (Object.values(tenant).every((c) => d.table.columns.some((col) => col.name === c)))
			tied.set(name, { columns: tenant });
	tieRoot(drafts, tenant, tied);
	tieByJoins(drafts, tied);
	return tied;
}
