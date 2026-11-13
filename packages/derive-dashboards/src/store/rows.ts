import type { Author, DashAdapter, Doc, Draft, Row, Tenant } from "@derive-dashboards/core";
import { loadDocument } from "@derive-dashboards/core/schema";
import { HttpError } from "../http";
import { sameTenant, tenantHash } from "./tenant";

/** The store's own reads and writes of single rows, shared by drafts and publishing. */

export const now = () => new Date().toISOString();

/** A stored document as this version reads it; one that cannot be read is a server error that names why. */
export function documentOf(spec: unknown, where: string): Doc {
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

/** A tenant's dashboard row by id or key, published or not, never archived; null when absent. */
export async function dashboardRow(
	db: DashAdapter,
	tenant: Tenant,
	by: { id: string } | { key: string },
): Promise<Row | null> {
	const field = "id" in by ? "id" : "key";
	const row = await db.findOne({
		table: "dd_dashboard",
		where: [
			{ field: "tenant_hash", value: await tenantHash(tenant) },
			{ field: "archived_at", op: "isNull" },
			{ field, value: "id" in by ? by.id : by.key },
		],
	});
	return row !== null && sameTenant(row["tenant"], tenant) ? row : null;
}

/** A dashboard's document at its current version; a built-in or new one has none yet. */
export async function headDoc(db: DashAdapter, row: Row): Promise<{ version: number; doc?: Doc }> {
	const version = row["current_version"] === null ? 0 : Number(row["current_version"]);
	if (version === 0) return { version };
	const stored = await db.findOne({
		table: "dd_dashboard_version",
		where: [
			{ field: "dashboard_id", value: row["id"] },
			{ field: "n", value: version },
		],
	});
	return { version, doc: documentOf(stored?.["spec"], `dashboard "${String(row["id"])}"`) };
}

/** A new dashboard row, unpublished: it serves nothing until its first publish. */
export async function insertDashboard(
	db: DashAdapter,
	a: { tenant: Tenant; author: Author; doc: Doc; key?: string },
): Promise<Row> {
	const at = now();
	const data: Row = {
		id: crypto.randomUUID(),
		tenant: a.tenant,
		tenant_hash: await tenantHash(a.tenant),
		key: a.key ?? null,
		title: a.doc.meta.title,
		description: a.doc.meta.description ?? null,
		owner_id: a.author.id,
		owner_kind: a.author.kind ?? "user",
		current_version: null,
		default_of: a.key ?? null,
		archived_at: null,
		created_at: at,
		updated_at: at,
	};
	await db.create({ table: "dd_dashboard", data });
	return data;
}

/** The author's draft row of a dashboard, open or closed; null when there has never been one. */
export function draftRow(
	db: DashAdapter,
	dashboardId: string,
	author: Author,
): Promise<Row | null> {
	return db.findOne({
		table: "dd_dashboard_draft",
		where: [
			{ field: "dashboard_id", value: dashboardId },
			{ field: "author_id", value: author.id },
		],
	});
}

export function draftOf(row: Row): Draft {
	return {
		dashboardId: String(row["dashboard_id"]),
		authorId: String(row["author_id"]),
		generation: Number(row["generation"]),
		revision: Number(row["revision"]),
		baseVersion: Number(row["base_version"]),
		doc: documentOf(row["spec"], `the draft of "${String(row["dashboard_id"])}"`),
	};
}

/** The author's open draft, or a refusal that says the edit is over. */
export async function openDraft(
	db: DashAdapter,
	a: { tenant: Tenant; id: string; author: Author },
): Promise<{ row: Row; dashboard: Row }> {
	const dashboard = await dashboardRow(db, a.tenant, { id: a.id });
	const row = dashboard === null ? null : await draftRow(db, a.id, a.author);
	if (dashboard === null || row === null || row["state"] !== "open")
		throw new HttpError(
			409,
			"DRAFT_CLOSED",
			"There is no open draft of this dashboard. Start editing again.",
		);
	return { row, dashboard };
}

/** Refuses an edit made against another revision of the draft than the current one. */
export function expectRevision(row: Row, expected: number): void {
	if (Number(row["revision"]) !== expected)
		throw new HttpError(
			409,
			"DRAFT_CONFLICT",
			"The draft changed since this edit was made. Reload the draft and try again.",
		);
}
