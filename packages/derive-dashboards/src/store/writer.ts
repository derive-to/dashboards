import type { DashboardStore, Model } from "@derive-to/dashboards-core";
import { applyDraft } from "./apply";
import { archiveDashboard } from "./archive";
import { discardDraft } from "./discard";
import { startDraft } from "./drafts";
import { publish } from "./publish";
import { createReader } from "./reader";
import { draftDocument, preview, rebase } from "./review";
import { dashboardRow, draftOf, draftRow, type StoreContext } from "./rows";
import { undo } from "./undo";
import { unpublished } from "./unpublished";
import { restore, versions } from "./versions";

/**
 * The store over any adapter: the read path, drafts, and publishing. Every write is one
 * transaction on the adapter; every lookup is by the tenant's hash and checks the stored tenant.
 */
export function createStore(store: StoreContext, model?: Model) {
	return {
		...createReader(store),
		getDraft: async (a) => {
			const dashboard = await dashboardRow(store, a.tenant, { id: a.id });
			const row = dashboard === null ? null : await draftRow(store, a.id, a.author);
			return row === null || row.state !== "open" ? null : draftOf(store, row);
		},
		startDraft: (a) => startDraft(store, a),
		applyDraft: (a) => applyDraft(store, a, model),
		discardDraft: (a) => discardDraft(store, a),
		unpublished: (a) => unpublished(store, a),
		undo: (a) => undo(store, a),
		preview: (a) => preview(store, a),
		draftDocument: (a) => draftDocument(store, a),
		rebase: (a) => rebase(store, a),
		publish: (a: Parameters<typeof publish>[1]) => publish(store, a),
		versions: (a) => versions(store, a),
		restore: (a) => restore(store, a),
		archive: (a) => archiveDashboard(store, a),
	} satisfies DashboardStore;
}
