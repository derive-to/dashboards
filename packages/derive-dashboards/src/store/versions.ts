import type { Author, DashAdapter, Published, Tenant, VersionEntry } from "@derive-dashboards/core";
import { HttpError } from "../http";
import { advanceHead, earlier, insertVersion } from "./publish";
import { authorIn, dashboardRow, documentOf, headDoc, inTransaction } from "./rows";

const HISTORY = 200;

/** A tenant's dashboard row, or a refusal that names it. */
async function existing(db: DashAdapter, tenant: Tenant, id: string) {
	const row = await dashboardRow(db, tenant, { id });
	if (row === null) throw new HttpError(404, "NOT_FOUND", `There is no dashboard "${id}".`);
	return row;
}

const optional = (value: unknown) =>
	value === null || value === undefined ? undefined : Number(value);

/** The dashboard's published versions, newest first: who made each, when, and from what. */
export async function versions(
	db: DashAdapter,
	a: { tenant: Tenant; id: string },
): Promise<VersionEntry[]> {
	const row = await existing(db, a.tenant, a.id);
	const rows = await db.findMany({
		table: "dd_dashboard_version",
		where: [{ field: "dashboard_id", value: row["id"] }],
		orderBy: [{ field: "n", direction: "desc" }],
		limit: HISTORY,
	});
	return rows.map((v) => {
		const basedOn = optional(v["based_on"]);
		const restoredFrom = optional(v["restored_from"]);
		const kind = v["author_kind"] === "agent" ? "agent" : "user";
		const proposedBy = authorIn(v, "proposed_by");
		return {
			version: Number(v["n"]),
			author: { id: String(v["author_id"]), kind },
			createdAt: String(v["created_at"]),
			...(basedOn === undefined ? {} : { basedOn }),
			...(restoredFrom === undefined ? {} : { restoredFrom }),
			...(proposedBy === undefined ? {} : { proposedBy }),
		};
	});
}

/**
 * Publishes an old version's document as the next version. The versions between stay in the
 * history, and open drafts replay onto it when they publish, as onto any newer version.
 */
export function restore(
	db: DashAdapter,
	a: {
		tenant: Tenant;
		id: string;
		author: Author;
		version: number;
		requestId: string;
		/** The current version the caller checked the restore against; another one refuses it. */
		expectedHead: number;
	},
): Promise<Published> {
	return inTransaction(db, async (tx) => {
		const row = await existing(tx, a.tenant, a.id);
		const done = await earlier(tx, row["id"], a.requestId);
		if (done !== null) return { dashboardId: a.id, version: Number(done["n"]) };
		const old = await tx.findOne({
			table: "dd_dashboard_version",
			where: [
				{ field: "dashboard_id", value: row["id"] },
				{ field: "n", value: a.version },
			],
		});
		if (old === null)
			throw new HttpError(404, "NOT_FOUND", `There is no version ${a.version} of "${a.id}".`);
		const head = await headDoc(tx, row);
		if (head.version !== a.expectedHead)
			throw new HttpError(409, "VERSION_CONFLICT", "The dashboard changed. Reload its history.");
		if (head.version === a.version)
			throw new HttpError(409, "VERSION_CONFLICT", `Version ${a.version} is already current.`);
		const doc = documentOf(old["spec"], `version ${a.version} of "${a.id}"`);
		await insertVersion(tx, {
			...a,
			dashboardId: row["id"],
			n: head.version + 1,
			doc,
			basedOn: head.version,
			restoredFrom: a.version,
		});
		await advanceHead(tx, row["id"], head.version, doc);
		return { dashboardId: a.id, version: head.version + 1 };
	});
}
