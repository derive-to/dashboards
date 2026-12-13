import type { Author, Tenant, UnpublishedDraft } from "@derive-to/dashboards-core";
import type { StoreContext } from "./rows";
import { dashboardRow, draftAuthorId, draftSpec } from "./rows";
import { tenantHash } from "./tenant";

/** The author's open drafts of dashboards nobody has published yet, newest first. */
export async function unpublished(
	store: StoreContext,
	a: { tenant: Tenant; author: Author },
): Promise<UnpublishedDraft[]> {
	const drafts = await store.db.findMany({
		table: "dd_dashboard_draft",
		where: [
			{ field: "tenant_hash", value: await tenantHash(a.tenant) },
			{ field: "author_kind", value: a.author.kind ?? "user" },
			{ field: "author_id", value: draftAuthorId(a.author) },
			{ field: "state", value: "open" },
			// A draft of a published dashboard started from a version; a new one's from none.
			{ field: "base_version", value: 0 },
		],
		orderBy: [{ field: "updated_at", direction: "desc" }],
		limit: 100,
	});
	const rows = await Promise.all(
		drafts.map((d) => dashboardRow(store, a.tenant, { id: String(d.dashboard_id) })),
	);
	return drafts.flatMap((d, i) => {
		const row = rows[i];
		if (row === null || row === undefined || row.current_version !== null) return [];
		// A built-in's copy keeps serving the built-in until published; it is listed as that.
		if (row.default_of !== null) return [];
		return [{ dashboardId: String(row.id), title: draftSpec(d).meta.title }];
	});
}
