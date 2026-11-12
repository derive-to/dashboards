import type {
	DashAdapter,
	DashboardHead,
	DashboardReader,
	Row,
	StoredVersion,
	Tenant,
	Where,
} from "@derive-dashboards/core";
import { loadDocument } from "@derive-dashboards/core/schema";
import { HttpError } from "../http";
import { sameTenant, tenantHash, tenantOf } from "./tenant";

const text = (value: unknown) => (typeof value === "string" ? value : undefined);

/** A stored document as this version reads it; one that cannot be read is a server error that names why. */
function documentOf(spec: unknown, where: string) {
	const loaded = loadDocument(spec);
	if (!loaded.ok) {
		const reason = loaded.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
		throw new HttpError(
			500,
			"RETRYABLE",
			`The stored document of ${where} cannot be read: ${reason}`,
		);
	}
	return loaded.doc;
}

function headOf(row: Row, spec: unknown): DashboardHead {
	const id = String(row["id"]);
	const optional = (key: string, value: unknown) => {
		const t = text(value);
		return t === undefined ? {} : { [key]: t };
	};
	return {
		id,
		...optional("key", row["key"]),
		...optional("defaultOf", row["default_of"]),
		tenant: tenantOf(row["tenant"]),
		title: String(row["title"]),
		...optional("description", row["description"]),
		ownerId: String(row["owner_id"]),
		currentVersion: Number(row["current_version"]),
		token: `${id}@${String(row["current_version"])}`,
		doc: documentOf(spec, `dashboard "${id}"`),
		...optional("archivedAt", row["archived_at"]),
	};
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
	async #head(row: Row | null, tenant: Tenant): Promise<DashboardHead | null> {
		if (row === null || !sameTenant(row["tenant"], tenant)) return null;
		if (row["current_version"] === null) return null;
		const version = await this.#version(String(row["id"]), Number(row["current_version"]));
		return headOf(row, version?.["spec"]);
	}

	async get({ tenant, idOrKey }: { tenant: Tenant; idOrKey: string }) {
		const live = await this.#live(tenant);
		const find = (field: string) =>
			this.#adapter.findOne({ table: "dd_dashboard", where: [...live, { field, value: idOrKey }] });
		return this.#head((await find("id")) ?? (await find("key")), tenant);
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
		const heads = await Promise.all(rows.slice(0, limit).map((row) => this.#head(row, tenant)));
		return {
			items: heads.filter((h) => h !== null),
			...(rows.length > limit ? { next: String(offset + limit) } : {}),
		};
	}

	async getVersion({ tenant, id, version }: { tenant: Tenant; id: string; version: number }) {
		const owner = await this.get({ tenant, idOrKey: id });
		const row = owner === null ? null : await this.#version(owner.id, version);
		if (owner === null || row === null) return null;
		const stored: StoredVersion = {
			dashboardId: owner.id,
			version,
			doc: documentOf(row["spec"], `version ${version} of "${owner.id}"`),
			author: { id: String(row["author_id"]) },
			createdAt: String(row["created_at"]),
		};
		return stored;
	}
}

export function createReader(adapter: DashAdapter): DashboardReader {
	return new StoreReader(adapter);
}
