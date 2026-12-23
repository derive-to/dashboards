import type {
	Author,
	DashAdapter,
	Doc,
	Draft,
	DraftTarget,
	Row,
	Tenant,
} from "@derive-to/dashboards-core";
import { HttpError } from "../http";
import {
	dashboardRow,
	docDigest,
	draftAuthorId,
	draftConflict,
	draftOf,
	draftRow,
	headDoc,
	insertDashboard,
	inTransaction,
	now,
} from "./rows";
import { tenantHash } from "./tenant";

/**
 * The new dashboard a retried create already made, by the maker's request id; the same id
 * sent for a different dashboard is refused rather than answered with the first one.
 */
async function madeBefore(
	db: DashAdapter,
	a: { tenant: Tenant; author: Author; target: { create: Doc; requestId?: string } },
): Promise<Row | null> {
	const { requestId } = a.target;
	if (requestId === undefined) return null;
	const made = await db.findOne({
		table: "dd_dashboard",
		where: [
			{ field: "tenant_hash", value: await tenantHash(a.tenant) },
			{ field: "owner_kind", value: a.author.kind ?? "user" },
			{ field: "owner_id", value: a.author.id },
			{ field: "request_id", value: requestId },
			{ field: "archived_at", op: "isNull" },
		],
	});
	if (made !== null && made.request_digest !== (await docDigest(a.target.create)))
		throw new HttpError(
			409,
			"REQUEST_REUSED",
			`The request id "${requestId}" already made "${String(made.title)}". Send a new one for another dashboard.`,
		);
	return made;
}

/** The dashboard row a draft edits, made for a built-in or a new dashboard the first time. */
async function targetRow(
	db: DashAdapter,
	a: { tenant: Tenant; author: Author; target: DraftTarget },
): Promise<{ row: Row; base: Doc | undefined }> {
	const { target } = a;
	if ("id" in target) {
		const row = await dashboardRow(db, a.tenant, { id: target.id });
		if (row === null)
			throw new HttpError(404, "NOT_FOUND", `There is no dashboard "${target.id}".`);
		return { row, base: undefined };
	}
	if ("builtIn" in target) {
		const found = await dashboardRow(db, a.tenant, { key: target.builtIn });
		const row =
			found ?? (await insertDashboard(db, { ...a, doc: target.doc, key: target.builtIn }));
		return { row, base: target.doc };
	}
	const made = await madeBefore(db, { ...a, target });
	const row =
		made ??
		(await insertDashboard(db, {
			...a,
			doc: target.create,
			...(target.requestId === undefined ? {} : { requestId: target.requestId }),
		}));
	return { row, base: target.create };
}

/**
 * A new draft of a dashboard for an author who has none open, from a document and the version it
 * is: the row they have, opened again as its next generation, or their first.
 */
export async function openFresh(
	tx: DashAdapter,
	a: { tenant: Tenant; author: Author; id: string; doc: Doc; version: number },
): Promise<Row> {
	const existing = await draftRow(tx, a.id, a.author);
	const fresh = {
		state: "open",
		closed_by: null,
		revision: 0,
		base_version: a.version,
		spec: a.doc,
		base_spec: a.doc,
		for_id: a.author.kind === "agent" ? (a.author.for ?? null) : null,
		steps: 0,
		named: [],
		next_seq: 0,
		updated_at: now(),
	};
	if (existing === null) {
		const data = {
			id: crypto.randomUUID(),
			dashboard_id: a.id,
			tenant_hash: await tenantHash(a.tenant),
			author_id: draftAuthorId(a.author),
			author_kind: a.author.kind ?? "user",
			generation: 1,
			...fresh,
		};
		await tx.create({ table: "dd_dashboard_draft", data });
		return data;
	}
	const generation = Number(existing.generation) + 1;
	const reopened = await tx.updateMany({
		table: "dd_dashboard_draft",
		where: [
			{ field: "id", value: existing.id },
			{ field: "generation", value: existing.generation },
			{ field: "revision", value: existing.revision },
			{ field: "state", value: "closed" },
		],
		set: { ...fresh, generation },
	});
	if (reopened !== 1) throw draftConflict();
	return { ...existing, ...fresh, generation };
}

/** An open draft, or the refusal that lets its author still list its steps and discard it. */
function readable(row: Row): Draft {
	try {
		return draftOf(row);
	} catch (cause) {
		throw new HttpError(
			409,
			"DRAFT_UNREADABLE",
			`Your draft of "${String(row.dashboard_id)}" cannot be opened: ${cause instanceof Error ? cause.message : String(cause)}`,
		);
	}
}

/** Whether a draft has no edit in it, and starts from a version that is no longer the current one. */
const isPassed = (open: Row, dashboard: Row) =>
	Number(open.steps) === 0 && Number(open.base_version) !== Number(dashboard.current_version ?? 0);

/**
 * An open draft with no edit in it, on the version published since. It stays the same draft, a
 * revision on, so an edit another page makes on it is made again here.
 */
async function movedTo(tx: DashAdapter, open: Row, head: { doc: Doc; version: number }) {
	const set = {
		spec: head.doc,
		base_spec: head.doc,
		base_version: head.version,
		revision: Number(open.revision) + 1,
		updated_at: now(),
	};
	const moved = await tx.updateMany({
		table: "dd_dashboard_draft",
		where: [
			{ field: "id", value: open.id },
			{ field: "generation", value: open.generation },
			{ field: "revision", value: open.revision },
			{ field: "state", value: "open" },
		],
		set,
	});
	if (moved !== 1) throw draftConflict();
	return { ...open, ...set };
}

/**
 * The author's open draft of the target, or a new one from its current document: the latest
 * published version, else the built-in's code document or the new dashboard's first one.
 */
export function startDraft(
	db: DashAdapter,
	a: { tenant: Tenant; author: Author; target: DraftTarget },
): Promise<Draft> {
	return inTransaction(db, async (tx) => {
		const { row, base } = await targetRow(tx, a);
		const id = String(row.id);
		const existing = await draftRow(tx, id, a.author);
		const open = existing?.state === "open" ? existing : undefined;
		if (open !== undefined && !isPassed(open, row)) return readable(open);
		const head = await headDoc(tx, row);
		const doc = head.doc ?? base;
		if (doc === undefined)
			throw new HttpError(404, "NOT_FOUND", `The dashboard "${id}" has no document to edit.`);
		return draftOf(
			open === undefined
				? await openFresh(tx, { ...a, id, doc, version: head.version })
				: await movedTo(tx, open, { doc, version: head.version }),
		);
	});
}
