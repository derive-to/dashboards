import type { Tenant } from "@derive-to/dashboards-core";
import { HttpError } from "../http";
import type { StoreContext } from "./rows";
import { dashboardRow, inTransaction, now } from "./rows";

/**
 * Archives a tenant's own dashboard: it leaves every list and read, and every open draft of it
 * closes. Its versions stay, so nothing published is lost. A built-in's copy cannot be archived;
 * its code document would come back in its place.
 */
export function archiveDashboard(
	store: StoreContext,
	a: { tenant: Tenant; id: string },
): Promise<void> {
	return inTransaction(store, async (tx) => {
		const row = await dashboardRow(tx, a.tenant, { id: a.id });
		if (row === null) throw new HttpError(404, "NOT_FOUND", `There is no dashboard "${a.id}".`);
		if (row.default_of !== null)
			throw new HttpError(400, "ARCHIVE_REFUSED", "A built-in dashboard cannot be deleted.");
		const at = now();
		await tx.db.updateMany({
			table: "dd_dashboard",
			where: [
				{ field: "id", value: row.id },
				{ field: "archived_at", op: "isNull" },
			],
			set: { archived_at: at },
		});
		const open = await tx.db.findMany({
			table: "dd_dashboard_draft",
			where: [
				{ field: "dashboard_id", value: row.id },
				{ field: "state", value: "open" },
			],
		});
		if (open.length > 0)
			await tx.db.deleteMany({
				table: "dd_dashboard_draft_command",
				where: [{ field: "draft_id", op: "in", value: open.map((d) => d.id) }],
			});
		await tx.db.updateMany({
			table: "dd_dashboard_draft",
			where: [
				{ field: "dashboard_id", value: row.id },
				{ field: "state", value: "open" },
			],
			set: { state: "closed", updated_at: at },
		});
	});
}
