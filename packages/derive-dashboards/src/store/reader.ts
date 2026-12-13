import type {
	DashAdapter,
	DashboardHead,
	DashboardReader,
	DashboardSummary,
	Row,
	Tenant,
} from "@derive-to/dashboards-core";
import type { StoreContext } from "./rows";
import { dashboardRow, documentDates, documentOf, versionRow } from "./rows";
import { sameTenant, tenantHash, tenantOf } from "./tenant";

const text = (value: unknown) => (typeof value === "string" ? value : undefined);

function summaryOf(row: Row): DashboardSummary {
	const id = String(row.id);
	const optional = (key: string, value: unknown) => {
		const t = text(value);
		return t === undefined ? {} : { [key]: t };
	};
	return {
		id,
		...optional("key", row.key),
		...optional("defaultOf", row.default_of),
		tenant: tenantOf(row.tenant),
		title: String(row.title),
		...optional("description", row.description),
		ownerId: String(row.owner_id),
		ownerKind: row.owner_kind === "agent" ? "agent" : "user",
		currentVersion: Number(row.current_version),
		token: `${id}@${String(row.current_version)}`,
		...optional("archivedAt", row.archived_at),
	};
}

/**
 * The store's read path: a tenant's dashboards at their current versions, and any version by
 * number. Every lookup is by the tenant's hash and checks the stored tenant itself, so no read
 * can cross tenants.
 */
export function createReader(store: StoreContext) {
	const get: DashboardReader["get"] = async ({ tenant, ref }) =>
		storedHead(store, await dashboardRow(store, tenant, ref), tenant);
	return {
		get,
		async list({ tenant, cursor, limit }) {
			const offset = cursor === undefined ? 0 : Number(cursor);
			const rows = await store.db.findMany({
				table: "dd_dashboard",
				// Published ones only, so a page is never short.
				where: [
					{ field: "tenant_hash", value: await tenantHash(tenant) },
					{ field: "archived_at", op: "isNull" },
					{ field: "current_version", op: "notNull" },
				],
				orderBy: [
					{ field: "title", direction: "asc" },
					{ field: "id", direction: "asc" },
				],
				limit: limit + 1,
				offset,
			});
			// A list reads rows, never documents: the title and version are on the row.
			const items = rows.slice(0, limit).filter((row) => sameTenant(row.tenant, tenant));
			return {
				items: items.map((row) => summaryOf(row)),
				...(rows.length > limit ? { next: String(offset + limit) } : {}),
			};
		},
		async getVersion({ tenant, id, version }) {
			const owner = await get({ tenant, ref: { id } });
			if (owner === null) return null;
			const row = await versionRow(store, owner.id, version);
			if (row === null) return null;
			const source = documentOf(row.spec, `version ${version} of "${owner.id}"`);
			const doc = documentDates(source, store.omitDateRange);
			return {
				dashboardId: owner.id,
				version,
				doc,
				...(doc !== source && { source }),
				author: { id: String(row.author_id) },
				createdAt: String(row.created_at),
			};
		},
	} satisfies DashboardReader;
}

/** A stored dashboard row as viewers see it, its current version read: none until its first publish. */
export async function storedHead(
	store: StoreContext,
	row: Row | null,
	tenant: Tenant,
): Promise<DashboardHead | null> {
	if (row === null || !sameTenant(row.tenant, tenant)) return null;
	if (row.current_version === null) return null;
	const id = String(row.id);
	const spec = await versionSpec(store, id, Number(row.current_version));
	return { ...summaryOf(row), doc: documentOf(spec, `dashboard "${id}"`, store) };
}

/**
 * Published versions never change, so each store keeps the documents it read, by dashboard and
 * version, for the requests after (a tile, a filter's values): at most 500, the oldest first out.
 * The row read beside it still decides the tenant and which version is current.
 */
const specs = new WeakMap<DashAdapter, Map<string, Promise<unknown>>>();
const MOST_SPECS = 500;

function versionSpec(store: StoreContext, dashboardId: string, n: number): Promise<unknown> {
	const kept = specs.get(store.db) ?? new Map<string, Promise<unknown>>();
	specs.set(store.db, kept);
	const key = `${dashboardId}\u0000${String(n)}`;
	const found = kept.get(key);
	if (found !== undefined) return found;
	const read = versionRow(store, dashboardId, n).then((version) => version?.spec);
	// A failed read is not kept: the next request reads again.
	read.catch(() => kept.delete(key));
	kept.set(key, read);
	if (kept.size > MOST_SPECS) kept.delete(kept.keys().next().value ?? key);
	return read;
}
