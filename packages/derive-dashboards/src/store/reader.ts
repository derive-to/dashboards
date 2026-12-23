import type {
	DashAdapter,
	DashboardHead,
	DashboardReader,
	DashboardSummary,
	Row,
	StoredVersion,
	Tenant,
	Where,
} from "@derive-to/dashboards-core";
import { documentOf } from "./rows";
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

/** A dashboard with its document at its current version. */
function headOf(row: Row, spec: unknown): DashboardHead {
	return { ...summaryOf(row), doc: documentOf(spec, `dashboard "${String(row.id)}"`) };
}

/**
 * The store's read path: a tenant's dashboards at their current versions, and any version by
 * number. Every lookup is by the tenant's hash and checks the stored tenant itself, so no read
 * can cross tenants.
 */
class StoreReader implements DashboardReader {
	readonly #adapter: DashAdapter;

	constructor(adapter: DashAdapter) {
		this.#adapter = adapter;
	}

	async #live(tenant: Tenant): Promise<Where[]> {
		return [
			{ field: "tenant_hash", value: await tenantHash(tenant) },
			{ field: "archived_at", op: "isNull" },
		];
	}

	#version(dashboardId: string, n: number): Promise<Row | null> {
		return this.#adapter.findOne({
			table: "dd_dashboard_version",
			where: [
				{ field: "dashboard_id", value: dashboardId },
				{ field: "n", value: n },
			],
		});
	}

	/** A dashboard as viewers see it: none until its first publish. */
	#head(row: Row | null, tenant: Tenant): Promise<DashboardHead | null> {
		return storedHead(this.#adapter, row, tenant);
	}

	async get({ tenant, ref }: { tenant: Tenant; ref: { id: string } | { key: string } }) {
		const live = await this.#live(tenant);
		const where = "id" in ref ? { field: "id", value: ref.id } : { field: "key", value: ref.key };
		const row = await this.#adapter.findOne({ table: "dd_dashboard", where: [...live, where] });
		return this.#head(row, tenant);
	}

	async list({ tenant, cursor, limit }: { tenant: Tenant; cursor?: string; limit: number }) {
		const offset = cursor === undefined ? 0 : Number(cursor);
		const rows = await this.#adapter.findMany({
			table: "dd_dashboard",
			// Published ones only, so a page is never short.
			where: [...(await this.#live(tenant)), { field: "current_version", op: "notNull" }],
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
	}

	async getVersion({ tenant, id, version }: { tenant: Tenant; id: string; version: number }) {
		const owner = await this.get({ tenant, ref: { id } });
		const row = owner === null ? null : await this.#version(owner.id, version);
		if (owner === null || row === null) return null;
		const stored: StoredVersion = {
			dashboardId: owner.id,
			version,
			doc: documentOf(row.spec, `version ${version} of "${owner.id}"`),
			author: { id: String(row.author_id) },
			createdAt: String(row.created_at),
		};
		return stored;
	}
}

/** The document of one published version, which never changes. */
export const documentIn = async (db: DashAdapter, id: string, version: number) =>
	documentOf(await versionSpec(db, id, version), `version ${String(version)} of "${id}"`);

/** A stored dashboard row as viewers see it, its current version read: none until its first publish. */
export async function storedHead(
	adapter: DashAdapter,
	row: Row | null,
	tenant: Tenant,
): Promise<DashboardHead | null> {
	if (row === null || !sameTenant(row.tenant, tenant)) return null;
	if (row.current_version === null) return null;
	return headOf(row, await versionSpec(adapter, String(row.id), Number(row.current_version)));
}

/**
 * Published versions never change, so each store keeps the documents it read, by dashboard and
 * version, for the requests after (a tile, a filter's values): at most 500, the oldest first out.
 * The row read beside it still decides the tenant and which version is current.
 */
const specs = new WeakMap<DashAdapter, Map<string, Promise<unknown>>>();
const MOST_SPECS = 500;

function versionSpec(adapter: DashAdapter, dashboardId: string, n: number): Promise<unknown> {
	const kept = specs.get(adapter) ?? new Map<string, Promise<unknown>>();
	specs.set(adapter, kept);
	const key = `${dashboardId}\u0000${String(n)}`;
	const found = kept.get(key);
	if (found !== undefined) return found;
	const read = adapter
		.findOne({
			table: "dd_dashboard_version",
			where: [
				{ field: "dashboard_id", value: dashboardId },
				{ field: "n", value: n },
			],
		})
		.then((version) => version?.spec);
	// A failed read is not kept: the next request reads again.
	read.catch(() => kept.delete(key));
	kept.set(key, read);
	if (kept.size > MOST_SPECS) kept.delete(kept.keys().next().value ?? key);
	return read;
}

export function createReader(adapter: DashAdapter): DashboardReader {
	return new StoreReader(adapter);
}
