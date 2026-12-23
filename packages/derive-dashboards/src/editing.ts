import {
	type Author,
	type DashboardStore,
	type Doc,
	type Draft,
	type DraftTarget,
	type Principal,
	principalTenant,
	type Viewer,
} from "@derive-to/dashboards-core";
import { codeDocument } from "./dashboard-documents";
import { expectServedAs, parseDashboardId } from "./dashboard-id";
import { adapterFor, loadDashboard } from "./dashboards";
import type { Runtime } from "./execute";
import { allows } from "./grant";
import { HttpError } from "./http";
import { dashboardResource } from "./owner";
import { requestDashboardRow } from "./request-rows";
import { rebased } from "./store/review";
import { draftClosed, draftOf, draftRow } from "./store/rows";
import { createStore } from "./store/writer";

/** What the draft endpoints share: the store, how a client's id maps to a row, and who edits. */

type User = Principal & { viewer: Viewer };

/** The store for this request; editing without one is refused with what to configure. */
export function storeFor(rt: Runtime, request: Request): DashboardStore {
	const adapter = adapterFor(rt.options, request);
	if (adapter === undefined)
		throw new HttpError(
			400,
			"STORE_REQUIRED",
			"Editing dashboards needs a store: pass `database` to deriveDashboards.",
		);
	return createStore(adapter, {
		model: rt.drillModel,
		kinds: rt.kinds,
		mirror: rt.options.mirror,
	});
}

/**
 * What a draft of `id` starts from: a built-in by its key, or a stored dashboard by the one id
 * it answers to (a built-in's copy is reached only by its built-in id).
 */
export async function targetOf(
	rt: Runtime,
	request: Request,
	user: User,
	id: string,
): Promise<DraftTarget> {
	const ref = parseDashboardId(id);
	if ("id" in ref) {
		await storedId(rt, request, user, id);
		return ref;
	}
	const { key } = ref;
	const code = codeDocument(rt.dashboards, key);
	if (code === undefined) throw new HttpError(404, "NOT_FOUND", `There is no dashboard "${id}".`);
	return { builtIn: key, doc: code };
}

/** Who edits, and in which tenant, from the request's principal: a person, or an agent and whom it acts for. */
export function editorOf(user: User): { tenant: Record<string, string>; author: Author } {
	const { agent } = user.viewer;
	const author: Author =
		agent === undefined
			? { id: user.viewer.id, kind: "user" }
			: { id: user.viewer.id, kind: "agent", for: agent.for };
	return { tenant: principalTenant(user), author };
}

/**
 * Whose draft an edit is on. An agent has a draft of its own, or with `forPerson` works on the
 * draft of the person it acts for, each edit marked as its own (`by`): they see it arrive, and it
 * is theirs to undo or publish. What it may read and change is still what it may itself.
 */
export function draftEditorOf(user: User, a: { forPerson?: true | undefined }) {
	const { tenant, author } = editorOf(user);
	if (a.forPerson !== true) return { tenant, author };
	if (author.kind !== "agent" || author.for === undefined)
		throw new HttpError(
			400,
			"BODY_INVALID",
			"forPerson: only an agent signed in for a person works on that person's draft.",
		);
	return { tenant, author: { id: author.for, kind: "user" as const }, by: author };
}

/** The stored row id behind the id a client uses: a built-in's copy is found by its key. */
export async function rowId(rt: Runtime, request: Request, user: User, id: string) {
	const stored = await storedId(rt, request, user, id);
	if (stored === null) throw draftClosed();
	return stored;
}

/**
 * The stored row id behind a client's id, or null for a built-in nobody has customized. A
 * built-in's copy named by its stored id is refused: it answers only to its built-in id.
 */
export async function storedId(rt: Runtime, request: Request, user: User, id: string) {
	const ref = parseDashboardId(id);
	const adapter = adapterFor(rt.options, request);
	const row =
		adapter === undefined
			? null
			: await requestDashboardRow(
					request,
					{ adapter, mirror: rt.options.mirror },
					principalTenant(user),
					ref,
				);
	expectServedAs(row, ref, id);
	if ("id" in ref) return id;
	return row === null ? null : String(row.id);
}

/**
 * The document tiles run against for the viewer's open draft: the draft, or what publishing it
 * would make now. Refused without `edit`.
 */
export async function draftDoc(
	rt: Runtime,
	request: Request,
	user: User,
	a: { id: string; as: "draft" | "merged" },
): Promise<Doc> {
	const resource = await dashboardResource(rt.options, request, user, a.id);
	const can = await allows(rt.options.access, user.viewer, "edit", resource);
	if (!can) throw new HttpError(403, "FORBIDDEN", "Running a draft needs edit on its dashboard.");
	const doc = await storeFor(rt, request).draftDocument({
		...editorOf(user),
		id: await rowId(rt, request, user, a.id),
		as: a.as,
	});
	if (doc === null) throw draftClosed();
	return doc;
}

/**
 * The document a dashboard is served as now, which a draft of it stands beside: its current
 * published version, or for a built-in nobody has customized, its code document. None for a
 * dashboard nobody has published: everything in a draft of one is its author's own.
 */
export async function servedDoc(
	rt: Runtime,
	request: Request,
	user: User,
	id: string,
): Promise<Doc | undefined> {
	try {
		return (await loadDashboard(rt, request, user, { id })).document;
	} catch (error) {
		if (error instanceof HttpError && error.status === 404) return undefined;
		throw error;
	}
}

/**
 * The document a publish on top of version `head` is committed over: that version's own, which
 * never changes, or with nothing published yet, a built-in's code document. None for a new
 * dashboard: everything in its first version is its author's own.
 */
export async function committedOver(
	rt: Runtime,
	request: Request,
	user: User,
	at: { dashboardId: string; id: string; head: number },
): Promise<Doc | undefined> {
	if (at.head > 0) {
		const { tenant } = editorOf(user);
		const version = await storeFor(rt, request).getVersion({ tenant, id: at.id, version: at.head });
		return version?.doc;
	}
	const ref = parseDashboardId(at.dashboardId);
	return "key" in ref ? codeDocument(rt.dashboards, ref.key) : undefined;
}

/**
 * What moving the editor's draft onto a newer version would leave, nothing written
 * (`rebased`): for the check a rebase passes before it is made.
 */
export function rebasedDraft(rt: Runtime, request: Request, a: Parameters<typeof rebased>[1]) {
	const adapter = adapterFor(rt.options, request);
	if (adapter === undefined) throw draftClosed();
	return rebased(adapter, a);
}

/**
 * A dashboard the caller made and has not published: served to them alone, from their draft.
 * Null when there is none, so the caller's refusal stands.
 */
export function unpublishedFor(
	rt: Runtime,
	request: Request,
	user: User,
	id: string,
): Promise<Draft | null> {
	const adapter = adapterFor(rt.options, request);
	if (adapter === undefined || "key" in parseDashboardId(id)) return Promise.resolve(null);
	return createStore(adapter).getDraft({ ...editorOf(user), id });
}

/** The caller's own new dashboards, for the list: only they see them until they publish. */
export async function ownUnpublished(rt: Runtime, request: Request, user: User) {
	const adapter = adapterFor(rt.options, request);
	if (adapter === undefined) return [];
	const drafts = await createStore(adapter).unpublished(editorOf(user));
	return drafts.map((d) => ({
		id: d.dashboardId,
		title: d.title,
		version: 0,
		unpublished: true as const,
	}));
}

/** Whether the caller has an open draft of this dashboard, so a client offers to resume it. */
export async function hasOpenDraft(rt: Runtime, request: Request, user: User, id: string) {
	const adapter = adapterFor(rt.options, request);
	const stored = adapter === undefined ? null : await storedId(rt, request, user, id);
	if (adapter === undefined || stored === null) return false;
	// `storedId` found the row in the viewer's tenant (read once per request): only the draft is left.
	const row = await draftRow(adapter, stored, editorOf(user).author);
	// An open draft with nothing in it (Edit, then left) is not work to resume: Edit says Edit.
	return row !== null && row.state === "open" && draftOf(row).changes.length > 0;
}
