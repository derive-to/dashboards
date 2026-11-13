import type {
	Author,
	DashAdapter,
	Published,
	Tenant,
	VersionEntry,
} from "@derive-to/dashboards-core";
import { HttpError } from "../http";
import { advanceHead, earlier, insertVersion } from "./publish";
import { dashboardRow, documentOf, headDoc, inTransaction } from "./rows";

const PAGE = 50;

/** A tenant's dashboard row, or a refusal that names it. */
async function existing(db: DashAdapter, tenant: Tenant, id: string) {
	const row = await dashboardRow(db, tenant, { id });
	if (row === null) throw new HttpError(404, "NOT_FOUND", `There is no dashboard "${id}".`);
	return row;
}

const optional = (value: unknown) =>
	value === null || value === undefined ? undefined : Number(value);

/**
 * A page of the dashboard's published versions, newest first, before a version when given:
 * who made each, when, and from what.
 */
export async function versions(
	db: DashAdapter,
	a: { tenant: Tenant; id: string; before?: number; limit?: number },
): Promise<VersionEntry[]> {
	const row = await existing(db, a.tenant, a.id);
	// A dashboard nobody has published has no history, and is only its maker's: to anyone
	// asking for its history it does not exist, as it does not to /dashboards/get.
	if (row["current_version"] === null)
		throw new HttpError(404, "NOT_FOUND", `There is no dashboard "${a.id}".`);
	const rows = await db.findMany({
		table: "dd_dashboard_version",
		where: [
			{ field: "dashboard_id", value: row["id"] },
			...(a.before === undefined ? [] : [{ field: "n", op: "lt" as const, value: a.before }]),
		],
		orderBy: [{ field: "n", direction: "desc" }],
		limit: Math.min(a.limit ?? PAGE, PAGE),
	});
	return rows.map((v) => {
		const basedOn = optional(v["based_on"]);
		const restoredFrom = optional(v["restored_from"]);
		const kind = v["author_kind"] === "agent" ? "agent" : "user";
		return {
			version: Number(v["n"]),
			author: { id: String(v["author_id"]), kind },
			createdAt: String(v["created_at"]),
			...(basedOn === undefined ? {} : { basedOn }),
			...(restoredFrom === undefined ? {} : { restoredFrom }),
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
		const done = await earlier(tx, row["id"], a.requestId, a.author);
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
