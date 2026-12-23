import type { DashAdapter, DashboardStore } from "@derive-to/dashboards-core";
import { applyDraft } from "./apply";
import { discardDraft } from "./discard";
import { startDraft } from "./drafts";
import { inStep } from "./mirror";
import { dashboardRow, draftOf, draftRow } from "./rows";
import type { StoreRules } from "./rules";
import { editSteps, undo } from "./undo";
import { unpublished } from "./unpublished";

type Editing = Pick<
	DashboardStore,
	"getDraft" | "startDraft" | "applyDraft" | "discardDraft" | "unpublished" | "undo" | "editSteps"
>;

/** A person's or an agent's own draft: opened, edited, stepped back, dropped. */
export function draftMethods(db: DashAdapter, rules: StoreRules): Editing {
	return {
		getDraft: async (a) => {
			const dashboard = await dashboardRow(db, a.tenant, { id: a.id });
			const row = dashboard === null ? null : await draftRow(db, a.id, a.author);
			return row === null || row.state !== "open" ? null : draftOf(row);
		},
		startDraft: async (a) => {
			if ("id" in a.target) await inStep(db, rules.mirror, { tenant: a.tenant, id: a.target.id });
			return startDraft(db, a);
		},
		applyDraft: (a) => applyDraft(db, a, rules),
		discardDraft: (a) => discardDraft(db, a),
		unpublished: (a) => unpublished(db, a),
		undo: (a) => undo(db, a),
		editSteps: (a) => editSteps(db, a),
	};
}
