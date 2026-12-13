import type { DashboardStore, Model } from "@derive-to/dashboards-core";
import { applyDraft } from "./apply";
import { discardDraft } from "./discard";
import { startDraft } from "./drafts";
import type { StoreContext } from "./rows";
import { dashboardRow, draftOf, draftRow } from "./rows";
import { undo } from "./undo";
import { unpublished } from "./unpublished";

type Editing = Pick<
	DashboardStore,
	"getDraft" | "startDraft" | "applyDraft" | "discardDraft" | "unpublished" | "undo"
>;

/** A person's or an agent's own draft: opened, edited, stepped back, dropped. */
export function draftMethods(store: StoreContext, model?: Model): Editing {
	return {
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
	};
}
