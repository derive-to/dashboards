import type { Author, Doc, Draft, DraftTarget, Row, Tenant } from "@derive-to/dashboards-core";
import { HttpError } from "../http";
import type { StoreContext } from "./rows";
import {
	dashboardRow,
	docDigest,
	documentDates,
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

type Target = DraftTarget & { original?: Doc; requestDigest?: string };
export type NewDraft = Extract<Target, { create: Doc }>;

/**
 * The new dashboard a retried create already made, by the maker's request id; the same id
 * sent for a different dashboard is refused rather than answered with the first one.
 */
async function madeBefore(
	store: StoreContext,
	a: { tenant: Tenant; author: Author; target: NewDraft },
): Promise<Row | null> {
	const { requestId } = a.target;
	if (requestId === undefined) return null;
	const made = await store.db.findOne({
		table: "dd_dashboard",
		where: [
			{ field: "tenant_hash", value: await tenantHash(a.tenant) },
			{ field: "owner_kind", value: a.author.kind ?? "user" },
			{ field: "owner_id", value: a.author.id },
			{ field: "request_id", value: requestId },
			{ field: "archived_at", op: "isNull" },
		],
	});
	if (made === null || made.request_digest === a.target.requestDigest) return made;
	// Older rows hashed the initial document. Some hosts already omitted dates on read.
	if (
		made.request_digest !== (await docDigest(a.target.create)) &&
		(a.target.original === undefined ||
			made.request_digest !== (await docDigest(a.target.original)))
	)
		throw new HttpError(
			409,
			"REQUEST_REUSED",
			`The request id "${requestId}" already made "${String(made.title)}". Send a new one for another dashboard.`,
		);
	return made;
}

/** The dashboard row a draft edits, made for a built-in or a new dashboard the first time. */
async function targetRow(
	store: StoreContext,
	a: { tenant: Tenant; author: Author; target: Target },
): Promise<{ row: Row; base: Doc | undefined }> {
	const { target } = a;
	if ("id" in target) {
		const row = await dashboardRow(store, a.tenant, { id: target.id });
		if (row === null)
			throw new HttpError(404, "NOT_FOUND", `There is no dashboard "${target.id}".`);
		return { row, base: undefined };
	}
	if ("builtIn" in target) {
		const found = await dashboardRow(store, a.tenant, { key: target.builtIn });
		const row =
			found ?? (await insertDashboard(store, { ...a, doc: target.doc, key: target.builtIn }));
		return { row, base: target.doc };
	}
	const made = await madeBefore(store, { ...a, target });
	const row = made ?? (await insertDashboard(store, { ...a, doc: target.create, request: target }));
	return { row, base: target.create };
}

/**
 * The author's open draft of the target, or a new one from its current document: the latest
 * published version, else the built-in's code document or the new dashboard's first one.
 */
export function startDraft(
	store: StoreContext,
	a: { tenant: Tenant; author: Author; target: Target },
): Promise<Draft> {
	return inTransaction(store, async (tx) => {
		const { row, base } = await targetRow(tx, a);
		const id = String(row.id);
		const existing = await draftRow(tx, id, a.author);
		if (existing?.state === "open") return draftOf(tx, existing);
		const head = await headDoc(tx, row);
		const source = head.doc ?? base;
		if (source === undefined)
			throw new HttpError(404, "NOT_FOUND", `The dashboard "${id}" has no document to edit.`);
		const doc = documentDates(source, tx.omitDateRange);
		const fresh = {
			state: "open",
			closed_by: null,
			revision: 0,
			base_version: head.version,
			spec: doc,
			base_spec: doc,
			origin_version: null,
			origin_spec: null,
			for_id: a.author.kind === "agent" ? (a.author.for ?? null) : null,
			steps: 0,
			named: [],
			next_seq: 0,
			updated_at: now(),
		};
		if (existing === null) {
			const data = {
				id: crypto.randomUUID(),
				dashboard_id: id,
				tenant_hash: await tenantHash(a.tenant),
				author_id: draftAuthorId(a.author),
				author_kind: a.author.kind ?? "user",
				generation: 1,
				...fresh,
			};
			await tx.db.create({ table: "dd_dashboard_draft", data });
			return draftOf(tx, data);
		}
		const generation = Number(existing.generation) + 1;
		const reopened = await tx.db.updateMany({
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
		return draftOf(tx, { ...existing, ...fresh, generation });
	});
}
