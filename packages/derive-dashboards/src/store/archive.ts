import type { DashAdapter, Mirror, Row, Tenant } from "@derive-to/dashboards-core";
import { HttpError } from "../http";
import { savingWith } from "./mirror";
import { dashboardRow, now } from "./rows";

/** Takes a dashboard out of every list and read, and closes every open draft of it. Its versions stay. */
export async function closeDashboard(tx: DashAdapter, row: Row): Promise<void> {
	const at = now();
	await tx.updateMany({
		table: "dd_dashboard",
		where: [
			{ field: "id", value: row.id },
			{ field: "archived_at", op: "isNull" },
		],
		set: { archived_at: at },
	});
	const open = await tx.findMany({
		table: "dd_dashboard_draft",
		where: [
			{ field: "dashboard_id", value: row.id },
			{ field: "state", value: "open" },
		],
	});
	if (open.length > 0)
		await tx.deleteMany({
			table: "dd_dashboard_draft_command",
			where: [{ field: "draft_id", op: "in", value: open.map((d) => d.id) }],
		});
	await tx.updateMany({
		table: "dd_dashboard_draft",
		where: [
			{ field: "dashboard_id", value: row.id },
			{ field: "state", value: "open" },
		],
		set: { state: "closed", updated_at: at },
	});
}

/**
 * Archives a tenant's own dashboard (`closeDashboard`), and the host's copy of it with it. A
 * built-in's copy cannot be archived; its code document would come back in its place.
 */
export function archiveDashboard(
	db: DashAdapter,
	a: { tenant: Tenant; id: string },
	mirror: Mirror | undefined,
): Promise<void> {
	return savingWith(db, { mirror, ref: a }, async (tx) => {
		const row = await dashboardRow(tx, a.tenant, { id: a.id });
		if (row === null) throw new HttpError(404, "NOT_FOUND", `There is no dashboard "${a.id}".`);
		if (row.default_of !== null)
			throw new HttpError(400, "ARCHIVE_REFUSED", "A built-in dashboard cannot be deleted.");
		await closeDashboard(tx, row);
		await mirror?.deleted(tx, a);
	});
}
