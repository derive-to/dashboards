import type { Author, DashAdapter, Tenant } from "@derive-to/dashboards-core";
import { advanceDraft, expectRevision, inTransaction, now, openDraft } from "./rows";

/**
 * Drops the author's open draft. A dashboard that was never published, and that nobody else
 * is editing, goes with it: a new one disappears, and a built-in serves its code document.
 */
export function discardDraft(
	db: DashAdapter,
	a: { tenant: Tenant; id: string; author: Author; expectedRevision: number },
): Promise<{ removed: boolean }> {
	return inTransaction(db, async (tx) => {
		const { row, dashboard } = await openDraft(tx, a);
		expectRevision(row, a.expectedRevision);
		await tx.deleteMany({
			table: "dd_dashboard_draft_command",
			where: [{ field: "draft_id", value: row["id"] }],
		});
		const others = await tx.count({
			table: "dd_dashboard_draft",
			where: [
				{ field: "dashboard_id", value: dashboard["id"] },
				{ field: "state", value: "open" },
				{ field: "id", op: "ne", value: row["id"] },
			],
		});
		if (dashboard["current_version"] === null && others === 0) {
			await tx.deleteMany({
				table: "dd_dashboard_draft",
				where: [{ field: "dashboard_id", value: dashboard["id"] }],
			});
			await tx.deleteMany({
				table: "dd_dashboard",
				where: [{ field: "id", value: dashboard["id"] }],
			});
			// A built-in still serves its code document: only a new dashboard is gone.
			return { removed: dashboard["default_of"] === null };
		}
		await advanceDraft(tx, row, { state: "closed", updated_at: now() });
		return { removed: false };
	});
}
