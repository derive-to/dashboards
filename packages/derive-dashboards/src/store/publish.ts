import {
	type Author,
	type CommandBody,
	type DashAdapter,
	type Doc,
	type Published,
	type Row,
	reduceAll,
	type Tenant,
} from "@derive-dashboards/core";
import { HttpError } from "../http";
import {
	advanceDraft,
	dashboardRow,
	draftOf,
	draftRow,
	expectRevision,
	headDoc,
	inTransaction,
	now,
	openDraft,
} from "./rows";
import { tenantHash } from "./tenant";

/** The draft's commands in the order they were applied. */
async function commandsOf(tx: DashAdapter, draftId: unknown): Promise<CommandBody[]> {
	const rows = await tx.findMany({
		table: "dd_dashboard_draft_command",
		where: [{ field: "draft_id", value: draftId }],
		orderBy: [{ field: "seq", direction: "asc" }],
	});
	// The bodies were checked by the command schema when they were applied.
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion
	return rows.map((r) => r["body"] as CommandBody);
}

/**
 * The document to publish. When nobody published since the draft started, the draft itself.
 * Otherwise its commands replay on the newer version: they address widgets and controls by
 * id, so most edits apply as they are, and the latest edit of one widget wins. A command that
 * no longer applies (its widget was removed) refuses the publish with its reason.
 */
async function publishedDoc(tx: DashAdapter, draft: Row, dashboard: Row) {
	const current = draftOf(draft);
	const head = await headDoc(tx, dashboard);
	if (head.version === current.baseVersion || head.doc === undefined)
		return { doc: current.doc, head: head.version };
	const outcome = reduceAll(head.doc, await commandsOf(tx, draft["id"]));
	if (!outcome.ok)
		throw new HttpError(
			409,
			"REPLAY_REFUSED",
			`A newer version was published, and ${outcome.issue.message}`,
			[outcome.issue],
		);
	return { doc: outcome.doc, head: head.version, replayedOn: head.version };
}

/** The version a retried publish already made, found by its request id. */
export function earlier(tx: DashAdapter, dashboardId: unknown, requestId: string) {
	return tx.findOne({
		table: "dd_dashboard_version",
		where: [
			{ field: "dashboard_id", value: dashboardId },
			{ field: "request_id", value: requestId },
		],
	});
}

export async function insertVersion(
	tx: DashAdapter,
	a: {
		tenant: Tenant;
		author: Author;
		requestId: string;
		dashboardId: unknown;
		n: number;
		doc: Doc;
		basedOn: number;
		restoredFrom?: number;
	},
) {
	await tx.create({
		table: "dd_dashboard_version",
		data: {
			id: crypto.randomUUID(),
			dashboard_id: a.dashboardId,
			tenant_hash: await tenantHash(a.tenant),
			n: a.n,
			spec: a.doc,
			spec_version: a.doc.specVersion,
			author_id: a.author.id,
			author_kind: a.author.kind ?? "user",
			request_id: a.requestId,
			based_on: a.basedOn === 0 ? null : a.basedOn,
			restored_from: a.restoredFrom ?? null,
			message: null,
			created_at: now(),
		},
	});
}

/**
 * Makes `head + 1` the dashboard's current version, only if `head` still is: the unique version
 * number already stops two publishes, and this keeps the head from ever moving backwards.
 */
export async function advanceHead(tx: DashAdapter, dashboardId: unknown, head: number, doc: Doc) {
	const moved = await tx.updateMany({
		table: "dd_dashboard",
		where: [
			{ field: "id", value: dashboardId },
			head === 0
				? { field: "current_version", op: "isNull" }
				: { field: "current_version", value: head },
		],
		set: {
			current_version: head + 1,
			title: doc.meta.title,
			description: doc.meta.description ?? null,
			updated_at: now(),
		},
	});
	if (moved !== 1)
		throw new HttpError(503, "RETRYABLE", "Someone published at the same moment. Try again.");
}

/** The current version, when this request already closed the author's draft without edits. */
async function closedQuietly(
	tx: DashAdapter,
	a: { tenant: Tenant; id: string; author: Author; requestId: string },
): Promise<number | null> {
	const row = await draftRow(tx, a.id, a.author);
	if (row?.["state"] !== "closed" || row["closed_by"] !== a.requestId) return null;
	const dashboard = await dashboardRow(tx, a.tenant, { id: a.id });
	return dashboard?.["current_version"] === null || dashboard === null
		? null
		: Number(dashboard["current_version"]);
}

/**
 * Publishes the author's open draft as the dashboard's next version, in one transaction, and
 * closes the draft. A retry with the same request id returns the version it already made.
 */
export function publish(
	db: DashAdapter,
	a: { tenant: Tenant; id: string; author: Author; expectedRevision: number; requestId: string },
): Promise<Published> {
	return inTransaction(db, async (tx) => {
		if ((await dashboardRow(tx, a.tenant, { id: a.id })) === null)
			throw new HttpError(404, "NOT_FOUND", `There is no dashboard "${a.id}".`);
		const done = await earlier(tx, a.id, a.requestId);
		if (done !== null) return { dashboardId: a.id, version: Number(done["n"]) };
		const quiet = await closedQuietly(tx, a);
		if (quiet !== null) return { dashboardId: a.id, version: quiet };
		const { row, dashboard } = await openDraft(tx, a);
		expectRevision(row, a.expectedRevision);
		const current = dashboard["current_version"];
		// A draft with no edits changes nothing: it closes, and no empty version is made.
		if (Number(row["revision"]) === 0 && current !== null) {
			await advanceDraft(tx, row, { state: "closed", closed_by: a.requestId, updated_at: now() });
			return { dashboardId: a.id, version: Number(current) };
		}
		const { doc, head, replayedOn } = await publishedDoc(tx, row, dashboard);
		const n = head + 1;
		await insertVersion(tx, {
			...a,
			dashboardId: dashboard["id"],
			n,
			doc,
			basedOn: Number(row["base_version"]),
		});
		await advanceHead(tx, dashboard["id"], head, doc);
		await tx.deleteMany({
			table: "dd_dashboard_draft_command",
			where: [{ field: "draft_id", value: row["id"] }],
		});
		await advanceDraft(tx, row, { state: "closed", updated_at: now() });
		return { dashboardId: a.id, version: n, ...(replayedOn === undefined ? {} : { replayedOn }) };
	});
}
