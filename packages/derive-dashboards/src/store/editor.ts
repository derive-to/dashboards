import type { DashAdapter, DashboardStore } from "@derive-dashboards/core";
import { applyDraft } from "./apply";
import { loadDraft } from "./commands";
import { discardDraft } from "./discard";
import { startDraft } from "./drafts";
import { dashboardRow, draftRow } from "./rows";
import { undo } from "./undo";
import { unpublished } from "./unpublished";

type Editing = Pick<
	DashboardStore,
	"getDraft" | "startDraft" | "applyDraft" | "discardDraft" | "unpublished" | "undo"
>;

/** A person's or an agent's own draft: opened, edited, stepped back, dropped. */
export function draftMethods(db: DashAdapter): Editing {
	return {
		getDraft: async (a) => {
			const dashboard = await dashboardRow(db, a.tenant, { id: a.id });
			const row = dashboard === null ? null : await draftRow(db, a.id, a.author);
			return row === null || row["state"] !== "open" ? null : loadDraft(row);
		},
		startDraft: (a) => startDraft(db, a),
		applyDraft: (a) => applyDraft(db, a),
		discardDraft: (a) => discardDraft(db, a),
		unpublished: (a) => unpublished(db, a),
		undo: (a) => undo(db, a),
	};
}
