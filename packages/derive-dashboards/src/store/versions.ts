import type {
	Author,
	DashAdapter,
	Mirror,
	Published,
	StoredVersion,
	Tenant,
	VersionEntry,
} from "@derive-to/dashboards-core";
import { HttpError } from "../http";
import { commit } from "./commit";
import { savingWith } from "./mirror";
import { earlier } from "./publish";
import { dashboardRow, documentOf, headDoc } from "./rows";

const PAGE = 50;
const LISTED = ["n", "author_id", "author_kind", "created_at", "based_on", "restored_from"];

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
	if (row.current_version === null)
		throw new HttpError(404, "NOT_FOUND", `There is no dashboard "${a.id}".`);
	const rows = await db.findMany({
		table: "dd_dashboard_version",
		// A list says who and when: no document is read for it.
		fields: LISTED,
		where: [
			{ field: "dashboard_id", value: row.id },
			...(a.before === undefined ? [] : [{ field: "n", op: "lt" as const, value: a.before }]),
		],
		orderBy: [{ field: "n", direction: "desc" }],
		limit: Math.min(a.limit ?? PAGE, PAGE),
	});
	return rows.map((v) => {
		const basedOn = optional(v.based_on);
		const restoredFrom = optional(v.restored_from);
		const kind = v.author_kind === "agent" ? "agent" : "user";
		return {
			version: Number(v.n),
			author: { id: String(v.author_id), kind },
			createdAt: String(v.created_at),
			...(basedOn === undefined ? {} : { basedOn }),
			...(restoredFrom === undefined ? {} : { restoredFrom }),
		};
	});
}

/** The versions after one, oldest first, each with its document: what a copy elsewhere has not taken yet. */
export async function versionsSince(
	db: DashAdapter,
	a: { tenant: Tenant; id: string; after: number; limit?: number },
): Promise<StoredVersion[]> {
	const row = await existing(db, a.tenant, a.id);
	const rows = await db.findMany({
		table: "dd_dashboard_version",
		where: [
			{ field: "dashboard_id", value: row.id },
			{ field: "n", op: "gt", value: a.after },
		],
		orderBy: [{ field: "n", direction: "asc" }],
		limit: Math.min(a.limit ?? PAGE, PAGE),
	});
	return rows.map((v) => ({
		dashboardId: a.id,
		version: Number(v.n),
		doc: documentOf(v.spec, `version ${String(v.n)} of "${a.id}"`),
		author: { id: String(v.author_id), kind: v.author_kind === "agent" ? "agent" : "user" },
		createdAt: String(v.created_at),
	}));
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
	mirror: Mirror | undefined,
): Promise<Published> {
	return savingWith(db, { mirror, ref: a }, async (tx) => {
		const row = await existing(tx, a.tenant, a.id);
		const done = await earlier(tx, row.id, a.requestId, a.author);
		if (done !== null) return { dashboardId: a.id, version: Number(done.n) };
		const old = await tx.findOne({
			table: "dd_dashboard_version",
			where: [
				{ field: "dashboard_id", value: row.id },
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
		const doc = documentOf(old.spec, `version ${a.version} of "${a.id}"`);
		const at = { head: head.version, basedOn: head.version, restoredFrom: a.version };
		const version = await commit(tx, { ...a, ...at, doc }, mirror);
		return { dashboardId: a.id, version };
	});
}
