import type {
	Author,
	DashboardStore,
	Doc,
	Published,
	Row,
	Tenant,
} from "@derive-to/dashboards-core";
import { HttpError } from "../http";
import { keptCommands } from "./commands";
import { expectHead, mergedDraft } from "./review";
import type { StoreContext } from "./rows";
import {
	advanceDraft,
	dashboardRow,
	draftClosed,
	draftDocs,
	draftRow,
	expectDraftGeneration,
	expectRevision,
	headDoc,
	inTransaction,
	now,
} from "./rows";
import { tenantHash } from "./tenant";

/**
 * The document to publish: what the person reviewed. When nobody published since the draft
 * started, the draft itself; otherwise its commands replayed on the newer version, which the
 * review showed. A change that no longer applies refuses the publish until it is decided.
 */
async function publishedDoc(tx: StoreContext, draft: Row, dashboard: Row, expected: number) {
	const head = await headDoc(tx, dashboard);
	expectHead(head.version, expected);
	if (head.version === Number(draft.base_version) || head.doc === undefined)
		return { doc: draftDocs(tx, draft).doc, head: head.version };
	const merged = mergedDraft(tx, head.doc, await keptCommands(tx, draft.id));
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

const requestReused = (id: string) =>
	new HttpError(
		409,
		"REQUEST_REUSED",
		`The request id "${id}" already made a version of this dashboard. Send a new one.`,
	);

/** Request ids are unique per dashboard. Only the same author and operation can retry one. */
export async function earlier(
	tx: StoreContext,
	a: { id: string; author: Author; requestId: string },
	restoredFrom: number | null,
): Promise<number | null> {
	const done = await tx.db.findOne({
		table: "dd_dashboard_version",
		where: [
			{ field: "dashboard_id", value: a.id },
			{ field: "request_id", value: a.requestId },
		],
	});
	if (done === null) return null;
	if (
		done.author_kind !== (a.author.kind ?? "user") ||
		done.author_id !== a.author.id ||
		(done.restored_from ?? null) !== restoredFrom
	)
		throw requestReused(a.requestId);
	return Number(done.n);
}

export async function insertVersion(
	tx: StoreContext,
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
	await tx.db.create({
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
export async function advanceHead(tx: StoreContext, dashboardId: unknown, head: number, doc: Doc) {
	const moved = await tx.db.updateMany({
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

/**
 * What a publish already did, by the rows read once: the version a retry made (refusing new
 * edits sent with an old request id, which would otherwise publish nothing and say it worked),
 * or the current version when this request closed the draft without edits. Null for a new one.
 */
async function answeredBefore(
	tx: StoreContext,
	a: { id: string; author: Author; requestId: string },
	rows: { draft: Row | null; dashboard: Row },
): Promise<number | null> {
	const done = await earlier(tx, a, null);
	const { draft, dashboard } = rows;
	if (done !== null) {
		if (draft?.state === "open") throw requestReused(a.requestId);
		return done;
	}
	const quiet = draft?.state === "closed" && draft.closed_by === a.requestId;
	return quiet && dashboard.current_version !== null ? Number(dashboard.current_version) : null;
}

/**
 * Publishes the author's open draft as the dashboard's next version, in one transaction, and
 * closes the draft. A retry with the same request id returns the version it already made.
 */
export function publish(
	store: StoreContext,
	a: Parameters<DashboardStore["publish"]>[0] & { retryOnly?: true },
): Promise<Published> {
	return inTransaction(store, async (tx) => {
		// Each row read once: the dashboard, then the author's draft.
		const dashboard = await dashboardRow(tx, a.tenant, { id: a.id });
		if (dashboard === null)
			throw new HttpError(404, "NOT_FOUND", `There is no dashboard "${a.id}".`);
		const draft = await draftRow(tx, a.id, a.author);
		const before = await answeredBefore(tx, a, { draft, dashboard });
		if (before !== null) return { dashboardId: a.id, version: before };
		if (a.retryOnly === true || draft?.state !== "open") throw draftClosed();
		const row = draft;
		expectDraftGeneration(Number(row.generation), a.expectedGeneration);
		expectRevision(row, a.expectedRevision);
		const current = dashboard.current_version;
		// A draft with no edits changes nothing: it closes, and no empty version is made.
		if (Number(row.revision) === 0 && current !== null) {
			await advanceDraft(tx, row, { state: "closed", closed_by: a.requestId, updated_at: now() });
			return { dashboardId: a.id, version: Number(current) };
		}
		const { doc, head, replayedOn } = await publishedDoc(tx, row, dashboard, a.head);
		const n = head + 1;
		await insertVersion(tx, {
			...a,
			dashboardId: dashboard.id,
			n,
			doc,
			basedOn: Number(row.base_version),
		});
		await advanceHead(tx, dashboard.id, head, doc);
		await tx.db.deleteMany({
			table: "dd_dashboard_draft_command",
			where: [{ field: "draft_id", value: row.id }],
		});
		await advanceDraft(tx, row, { state: "closed", updated_at: now() });
		return { dashboardId: a.id, version: n, ...(replayedOn === undefined ? {} : { replayedOn }) };
	});
}
