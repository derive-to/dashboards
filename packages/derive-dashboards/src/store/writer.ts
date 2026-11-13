import type { DashAdapter, DashboardStore } from "@derive-dashboards/core";
import { applyDraft, discardDraft, startDraft } from "./drafts";
import { publish } from "./publish";
import { createReader } from "./reader";
import { dashboardRow, draftOf, draftRow } from "./rows";
import { unpublished } from "./unpublished";
import { restore, versions } from "./versions";

/**
 * The store over any adapter: the read path, and drafts and publishing. Every write is one
 * transaction on the adapter; every lookup is by the tenant's hash and checks the stored tenant.
 */
export function createStore(db: DashAdapter): DashboardStore {
	const reader = createReader(db);
	return {
		get: (a) => reader.get(a),
		list: (a) => reader.list(a),
		getVersion: (a) => reader.getVersion(a),
		getDraft: async (a) => {
			const dashboard = await dashboardRow(db, a.tenant, { id: a.id });
			const row = dashboard === null ? null : await draftRow(db, a.id, a.author);
			return row === null || row["state"] !== "open" ? null : draftOf(row);
		},
		startDraft: (a) => startDraft(db, a),
		applyDraft: (a) => applyDraft(db, a),
		discardDraft: (a) => discardDraft(db, a),
		unpublished: (a) => unpublished(db, a),
		publish: (a) => publish(db, a),
		versions: (a) => versions(db, a),
		restore: (a) => restore(db, a),
	};
}
