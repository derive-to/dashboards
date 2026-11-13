import {
	type Author,
	type DashAdapter,
	type Doc,
	type Published,
	type Row,
	replay,
	type Tenant,
} from "@derive-dashboards/core";
import { HttpError } from "../http";
import { keptCommands } from "./commands";
import { expectHead } from "./review";
import {
	advanceDraft,
	dashboardRow,
	draftDoc,
	draftRow,
	expectRevision,
	headDoc,
	inTransaction,
	now,
	openDraft,
} from "./rows";
import { tenantHash } from "./tenant";

/**
 * The document to publish: what the person reviewed. When nobody published since the draft
 * started, the draft itself; otherwise its commands replayed on the newer version, which the
 * review showed. A change that no longer applies refuses the publish until it is decided.
 */
async function publishedDoc(tx: DashAdapter, draft: Row, dashboard: Row, expected: number) {
	const head = await headDoc(tx, dashboard);
	expectHead(head.version, expected);
	if (head.version === Number(draft["base_version"]) || head.doc === undefined)
		return { doc: draftDoc(draft), head: head.version };
	const merged = replay(head.doc, await keptCommands(tx, draft["id"]));
	const refused = merged.outcomes.flatMap((o) => (o.applied ? [] : [o.issue]));
	const [issue] = refused;
	if (issue !== undefined)
		throw new HttpError(
			409,
			"REPLAY_REFUSED",
			`${String(refused.length)} of your changes no longer apply to version ${String(head.version)}: ${issue.message}`,
			{ issues: refused },
		);
	return { doc: merged.doc, head: head.version, replayedOn: head.version };
}

/** The version a retried publish already made, found by its request id. */
/**
 * The version a retried publish or restore already made, by its author's request id: a request
 * id is the author's own, so another author's same id is never taken for theirs.
 */
export function earlier(tx: DashAdapter, dashboardId: unknown, requestId: string, author: Author) {
	return tx.findOne({
		table: "dd_dashboard_version",
		where: [
			{ field: "dashboard_id", value: dashboardId },
			{ field: "request_id", value: requestId },
			{ field: "author_kind", value: author.kind ?? "user" },
			{ field: "author_id", value: author.id },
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
 * The version a retried publish already made, by its request id. A retry finds the draft it
 * published closed; an open draft means new edits sent with an old request id, which would
 * otherwise publish nothing and say it worked, so that is refused.
 */
async function retried(
	tx: DashAdapter,
	a: { id: string; author: Author; requestId: string },
): Promise<number | null> {
	const done = await earlier(tx, a.id, a.requestId, a.author);
	if (done === null) return null;
	const open = await draftRow(tx, a.id, a.author);
	if (open?.["state"] === "open")
		throw new HttpError(
			409,
			"REQUEST_REUSED",
			`The request id "${a.requestId}" already published version ${String(done["n"])}. Send a new one for this publish.`,
		);
	return Number(done["n"]);
}

/**
 * Publishes the author's open draft as the dashboard's next version, in one transaction, and
 * closes the draft. A retry with the same request id returns the version it already made.
 */
export function publish(
	db: DashAdapter,
	a: {
		tenant: Tenant;
		id: string;
		author: Author;
		expectedRevision: number;
		requestId: string;
		head: number;
	},
): Promise<Published> {
	return inTransaction(db, async (tx) => {
		if ((await dashboardRow(tx, a.tenant, { id: a.id })) === null)
			throw new HttpError(404, "NOT_FOUND", `There is no dashboard "${a.id}".`);
		const done = await retried(tx, a);
		if (done !== null) return { dashboardId: a.id, version: done };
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
		const { doc, head, replayedOn } = await publishedDoc(tx, row, dashboard, a.head);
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
