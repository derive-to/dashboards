import type { Author, Tenant } from "@derive-to/dashboards-core";
import type { StoreContext } from "./rows";
import { advanceDraft, expectRevision, inTransaction, now, openDraft } from "./rows";

/**
 * Drops the author's open draft. A custom dashboard that was never published and that nobody
 * else is editing goes with it. A built-in serves its code document and keeps its draft generation.
 */
export function discardDraft(
	store: StoreContext,
	a: {
		tenant: Tenant;
		id: string;
		author: Author;
		expectedGeneration?: number;
		expectedRevision: number;
	},
): Promise<{ removed: boolean }> {
	return inTransaction(store, async (tx) => {
		const { row, dashboard } = await openDraft(tx, a);
		expectRevision(row, a.expectedRevision);
		await advanceDraft(tx, row, { state: "closed", updated_at: now() });
		await tx.db.deleteMany({
			table: "dd_dashboard_draft_command",
			where: [{ field: "draft_id", value: row.id }],
		});
		// Built-ins can reopen under the same public ID. Keep the closed draft so the next
		// generation can reject edits prepared before the discard.
		if (dashboard.default_of !== null || dashboard.current_version !== null)
			return { removed: false };
		const others = await tx.db.count({
			table: "dd_dashboard_draft",
			where: [
				{ field: "dashboard_id", value: dashboard.id },
				{ field: "state", value: "open" },
				{ field: "id", op: "ne", value: row.id },
			],
		});
		if (others === 0) {
			await tx.db.deleteMany({
				table: "dd_dashboard_draft",
				where: [{ field: "dashboard_id", value: dashboard.id }],
			});
			await tx.db.deleteMany({
				table: "dd_dashboard",
				where: [{ field: "id", value: dashboard.id }],
			});
			return { removed: true };
		}
		return { removed: false };
	});
}
