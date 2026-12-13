import {
	type Author,
	canonical,
	type DashAdapter,
	type DashboardStore,
	type DashOptions,
	type Doc,
	type Draft,
	diffDocs,
	markShifted,
	type Row,
	type Tenant,
} from "@derive-to/dashboards-core";
import { loadDocument, VARIABLE_LEAF_GONE } from "@derive-to/dashboards-core/schema";
import { sha256 } from "../cache";
import { HttpError } from "../http";
import { sameTenant, tenantHash } from "./tenant";

/** The store's own reads and writes of single rows, shared by drafts and publishing. */

export type StoreContext = { db: DashAdapter } & Pick<DashOptions, "omitDateRange">;

export type StoreInput<Name extends keyof DashboardStore> = Parameters<DashboardStore[Name]>[0];

export const now = () => new Date().toISOString();

/** The complete document as readers see it. Edits and undo keep the stored period intact. */
export function documentDates(doc: Doc, omit?: DashOptions["omitDateRange"]): Doc {
	if (doc.scope.dateRange === undefined || omit?.(doc) !== true) return doc;
	const { dateRange: _dateRange, ...scope } = doc.scope;
	return { ...doc, scope };
}

/** A stored document as this version reads it; one that cannot be read is a server error that names why. */
export function documentOf(spec: unknown, where: string, store?: StoreContext): Doc {
	const loaded = loadDocument(spec);
	if (!loaded.ok) {
		const gone = loaded.issues.find((i) => i.message === VARIABLE_LEAF_GONE);
		// A variable never ran, so this document's tiles never could: the caller is told which field.
		if (gone !== undefined)
			throw new HttpError(400, "DOCUMENT_INVALID", `${gone.path.join(".")}: ${gone.message}`);
		const reason = loaded.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
		// Not retryable: the same stored document fails the same way until someone repairs it.
		throw new HttpError(
			500,
			"INTERNAL",
			`The stored document of ${where} cannot be read: ${reason}`,
		);
	}
	return documentDates(loaded.doc, store?.omitDateRange);
}

/** A tenant's dashboard row by id or key, published or not, never archived; null when absent. */
export async function dashboardRow(
	store: StoreContext,
	tenant: Tenant,
	by: { id: string } | { key: string },
): Promise<Row | null> {
	const field = "id" in by ? "id" : "key";
	const row = await store.db.findOne({
		table: "dd_dashboard",
		where: [
			{ field: "tenant_hash", value: await tenantHash(tenant) },
			{ field: "archived_at", op: "isNull" },
			{ field, value: "id" in by ? by.id : by.key },
		],
	});
	return row !== null && sameTenant(row.tenant, tenant) ? row : null;
}

export function versionRow(store: StoreContext, dashboardId: unknown, n: number) {
	return store.db.findOne({
		table: "dd_dashboard_version",
		where: [
			{ field: "dashboard_id", value: dashboardId },
			{ field: "n", value: n },
		],
	});
}

/** A dashboard's document at its current version; a built-in or new one has none yet. */
export async function headDoc(
	store: StoreContext,
	row: Row,
): Promise<{ version: number; doc?: Doc }> {
	const version = row.current_version === null ? 0 : Number(row.current_version);
	if (version === 0) return { version };
	const stored = await versionRow(store, row.id, version);
	return { version, doc: documentOf(stored?.spec, `dashboard "${String(row.id)}"`, store) };
}

/** A document's hash, by its canonical JSON. */
export const docDigest = (doc: Doc) => sha256(canonical(doc));

/** A new dashboard row, unpublished: it serves nothing until its first publish. */
export async function insertDashboard(
	store: StoreContext,
	a: {
		tenant: Tenant;
		author: Author;
		doc: Doc;
		key?: string;
		request?: { requestId?: string; requestDigest?: string };
	},
): Promise<Row> {
	const { requestId, requestDigest } = a.request ?? {};
	const digest = requestId === undefined ? null : (requestDigest ?? (await docDigest(a.doc)));
	const at = now();
	const data: Row = {
		id: crypto.randomUUID(),
		tenant: a.tenant,
		tenant_hash: await tenantHash(a.tenant),
		key: a.key ?? null,
		title: a.doc.meta.title,
		description: a.doc.meta.description ?? null,
		owner_id: a.author.id,
		owner_kind: a.author.kind ?? "user",
		current_version: null,
		default_of: a.key ?? null,
		request_id: requestId ?? null,
		request_digest: digest,
		archived_at: null,
		created_at: at,
		updated_at: at,
	};
	await store.db.create({ table: "dd_dashboard", data });
	return data;
}

/**
 * The id a draft row is kept under. An agent keeps one draft per dashboard for each person it
 * acts for, so its work for one person never mixes with its work for another. The draft's unique
 * key is (dashboard, author kind, author id), so an agent's id carries the person, length
 * first, which no two pairs of ids share. The person is also kept in `for_id`.
 */
export function draftAuthorId(author: Author): string {
	return author.kind === "agent" && author.for !== undefined
		? `${String(author.for.length)}:${author.for}:${author.id}`
		: author.id;
}

/** The id an author is known by, from the id their draft row is kept under. */
function authorIdOf(row: Row): string {
	const key = String(row.author_id);
	const person = row.for_id;
	if (row.author_kind !== "agent" || typeof person !== "string") return key;
	return key.slice(`${String(person.length)}:${person}:`.length);
}

/** The author's draft row of a dashboard, open or closed; null when there has never been one. */
export function draftRow(
	store: StoreContext,
	dashboardId: string,
	author: Author,
): Promise<Row | null> {
	return store.db.findOne({
		table: "dd_dashboard_draft",
		where: [
			{ field: "dashboard_id", value: dashboardId },
			{ field: "author_kind", value: author.kind ?? "user" },
			{ field: "author_id", value: draftAuthorId(author) },
		],
	});
}

export const draftSpec = (row: Row) =>
	documentOf(row.spec, `the draft of "${String(row.dashboard_id)}"`);

/** Commands never set the dashboard period. The stored draft may have a different
 * initial period from its template. That is the one to use on both sides of an edit.
 */
export function draftDocs(store: StoreContext, row: Row) {
	const draft = draftSpec(row);
	const initial = documentOf(
		row.base_spec,
		`the start of the draft of "${String(row.dashboard_id)}"`,
	);
	const omit = store.omitDateRange;
	const dateRange = draft.scope.dateRange;
	if (!omit || dateRange === undefined) return { base: documentDates(initial, omit), doc: draft };
	const base = documentDates({ ...initial, scope: { ...initial.scope, dateRange } }, omit);
	const doc = documentDates(
		draft,
		(current) => base.scope.dateRange === undefined || omit(current),
	);
	return { base, doc };
}

/** The document a draft first started from, once review moved it onto a newer version; else none. */
export const originDoc = (store: StoreContext, row: Row): Doc | undefined =>
	row.origin_spec === null || row.origin_spec === undefined
		? undefined
		: documentOf(
				row.origin_spec,
				`the first start of the draft of "${String(row.dashboard_id)}"`,
				store,
			);

/** Who a draft row names in a column pair, if anyone. */
export function authorIn(row: Row, prefix: string): Author | undefined {
	const id = row[`${prefix}_id`];
	if (typeof id !== "string") return undefined;
	return { id, kind: row[`${prefix}_kind`] === "agent" ? "agent" : "user" };
}

/** The widgets a draft row says its commands name. */
export const namedOf = (row: Row): Set<string> =>
	new Set(Array.isArray(row.named) ? row.named.map(String) : []);

/** A draft row as the client reads it: its document, changes and undo steps, from the row alone. */
export function draftOf(store: StoreContext, row: Row): Draft {
	const { base, doc } = draftDocs(store, row);
	return {
		dashboardId: String(row.dashboard_id),
		authorId: authorIdOf(row),
		generation: Number(row.generation),
		revision: Number(row.revision),
		baseVersion: Number(row.base_version),
		doc,
		changes: markShifted(diffDocs(base, doc), namedOf(row)),
		steps: Number(row.steps),
	};
}

/** The refusal for an edit made against another revision of the draft: the one wording of it. */
export const draftConflict = () =>
	new HttpError(
		409,
		"DRAFT_CONFLICT",
		"The draft changed since this edit was made. Reload the draft and try again.",
	);

/** The refusal for an edit to a draft that is no longer open: the one wording of it. */
export const draftClosed = () =>
	new HttpError(
		409,
		"DRAFT_CLOSED",
		"There is no open draft of this dashboard. Start editing again.",
	);

/** The author's open draft, or a refusal that says the edit is over. */
export async function openDraft(
	store: StoreContext,
	a: { tenant: Tenant; id: string; author: Author; expectedGeneration?: number },
): Promise<{ row: Row; dashboard: Row }> {
	const dashboard = await dashboardRow(store, a.tenant, { id: a.id });
	const row = dashboard === null ? null : await draftRow(store, a.id, a.author);
	if (dashboard === null || row === null || row.state !== "open") throw draftClosed();
	expectDraftGeneration(Number(row.generation), a.expectedGeneration);
	return { row, dashboard };
}

/** An older client can omit the generation. A guarded write must name this draft lifetime. */
export function expectDraftGeneration(
	current: number | undefined,
	expected: number | undefined,
): void {
	if (expected !== undefined && current !== expected) throw draftConflict();
}

/** Refuses an edit made against another revision of the draft than the current one. */
export function expectRevision(row: Row, expected: number): void {
	expectDraftRevision(Number(row.revision), expected);
}

/** Refuses an edit made against another revision than `current`, with the one message for it. */
export function expectDraftRevision(current: number | undefined, expected: number): void {
	if (current !== expected) throw draftConflict();
}

const ATTEMPTS = 3;

/**
 * Runs a write as one transaction, again when it lost a race: another writer took the same
 * unique key (a version number, a draft, a command id) or the database could not serialize
 * the two. The next attempt reads what the winner wrote, so it acknowledges, replays or
 * refuses with a reason. Past the attempts, the request is answered as retryable.
 */
export async function inTransaction<T>(
	store: StoreContext,
	work: (tx: StoreContext) => Promise<T>,
): Promise<T> {
	for (let attempt = 1; ; attempt += 1) {
		try {
			// oxlint-disable-next-line no-await-in-loop -- each attempt waits for the one before
			return await store.db.transaction((db) => work({ ...store, db }));
		} catch (error) {
			if (store.db.classifyError(error) === "other") throw error;
			if (attempt === ATTEMPTS)
				throw new HttpError(503, "RETRYABLE", "Others were editing at the same moment. Try again.");
		}
	}
}

/** Moves the draft to its next revision only if no other edit got there first. */
export async function advanceDraft(tx: StoreContext, row: Row, set: Row): Promise<void> {
	const moved = await tx.db.updateMany({
		table: "dd_dashboard_draft",
		where: [
			{ field: "id", value: row.id },
			{ field: "generation", value: row.generation },
			{ field: "revision", value: row.revision },
			{ field: "state", value: "open" },
		],
		set,
	});
	if (moved !== 1) throw draftConflict();
}
