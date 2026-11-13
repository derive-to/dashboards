import {
	type Command,
	type DashboardStore,
	type Doc,
	type Draft,
	type DraftTarget,
	lockChanged,
	type Principal,
	principalTenant,
	QueryReferenceError,
	type Resource,
	toWire,
	type Viewer,
} from "@derive-dashboards/core";
import { authorizeFree } from "./authorize";
import { adapterFor } from "./dashboards";
import type { Runtime } from "./execute";
import { HttpError } from "./http";
import { dashboardResource } from "./owner";
import { dashboardRow } from "./store/rows";
import { createStore } from "./store/writer";

/** What the draft endpoints share: the store, how a client's id maps to a row, and the edit checks. */

const DEFAULT = "default:";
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
	return createStore(adapter);
}

/** What a draft of `id` starts from: a built-in by its key, or a stored dashboard. */
export function targetOf(rt: Runtime, id: string): DraftTarget {
	if (!id.startsWith(DEFAULT)) return { id };
	const key = id.slice(DEFAULT.length);
	const code = (rt.options.dashboards ?? []).find((d) => d.key === key);
	if (code === undefined) throw new HttpError(404, "NOT_FOUND", `There is no dashboard "${id}".`);
	return { builtIn: key, doc: code.document };
}

/** Who edits, and in which tenant, from the request's principal. */
export function editorOf(user: User) {
	return { tenant: principalTenant(user), author: { id: user.viewer.id, kind: "user" as const } };
}

/** The stored row id behind the id a client uses: a built-in's copy is found by its key. */
export async function rowId(rt: Runtime, request: Request, user: User, id: string) {
	const stored = await storedId(rt, request, user, id);
	if (stored === null)
		throw new HttpError(
			409,
			"DRAFT_CLOSED",
			"There is no open draft of this dashboard. Start editing again.",
		);
	return stored;
}

/** The stored row id behind a client's id, or null for a built-in nobody has customized. */
export async function storedId(rt: Runtime, request: Request, user: User, id: string) {
	if (!id.startsWith(DEFAULT)) return id;
	const adapter = adapterFor(rt.options, request);
	const tenant = principalTenant(user);
	const row =
		adapter === undefined
			? null
			: await dashboardRow(adapter, tenant, { key: id.slice(DEFAULT.length) });
	return row === null ? null : String(row["id"]);
}

/** A stored query as the engine reads it; one that names a missing formula part is refused. */
function wireOf(query: Parameters<typeof toWire>[0]) {
	try {
		return toWire(query).wire;
	} catch (error) {
		if (error instanceof QueryReferenceError)
			throw new HttpError(400, "QUERY_REFERENCE", error.message);
		throw error;
	}
}

/**
 * Every query a batch adds or changes, each named query of a new widget included, must resolve against the model and be one the
 * editor may read: nobody builds a widget over data they cannot see. A lock needs `manage`.
 */
export async function checkCommands(
	rt: Runtime,
	viewer: Viewer,
	dashboard: Resource,
	commands: readonly Command[],
) {
	const queries = commands.flatMap((c) =>
		c.type === "widget.setQuery"
			? [c.query]
			: c.type === "widget.add"
				? Object.values(c.widget.queries)
				: [],
	);
	// oxlint-disable-next-line no-await-in-loop -- one check per query, in order
	for (const query of queries) await authorizeFree(rt.options, viewer, wireOf(query));
	if (commands.some((c) => c.type === "lock.set" || c.type === "lock.remove")) {
		const can = await rt.options.access.can(viewer, "manage", dashboard);
		if (!can) throw new HttpError(403, "FORBIDDEN", "Changing a dashboard's lock needs manage.");
	}
}

/** The viewer's open draft of a dashboard, for tiles run against it; refused without `edit`. */
export async function draftDoc(
	rt: Runtime,
	request: Request,
	user: User,
	id: string,
): Promise<Draft> {
	const resource = await dashboardResource(rt.options, request, user, id);
	const can = await rt.options.access.can(user.viewer, "edit", resource);
	if (!can) throw new HttpError(403, "FORBIDDEN", "Running a draft needs edit on its dashboard.");
	const draft = await storeFor(rt, request).getDraft({
		...editorOf(user),
		id: await rowId(rt, request, user, id),
	});
	if (draft === null)
		throw new HttpError(
			409,
			"DRAFT_CLOSED",
			"There is no open draft of this dashboard. Start editing again.",
		);
	return draft;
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
	if (adapter === undefined || id.startsWith(DEFAULT)) return Promise.resolve(null);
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
	return (await createStore(adapter).getDraft({ ...editorOf(user), id: stored })) !== null;
}

/**
 * A whole document an editor brings back, as a restore does: every query in it must be one they
 * may read, and if its lock differs from the current one, they need `manage`, exactly as if
 * they had made those changes by hand.
 */
export async function checkDocument(
	rt: Runtime,
	viewer: Viewer,
	dashboard: Resource,
	docs: { restored: Doc; current: Doc | undefined },
) {
	const { restored: doc, current } = docs;
	const queries = Object.values(doc.widgets).flatMap((w) => Object.values(w.queries));
	// oxlint-disable-next-line no-await-in-loop -- one check per query, in order
	for (const query of queries) await authorizeFree(rt.options, viewer, wireOf(query));
	if (current !== undefined && lockChanged(current, doc)) {
		const can = await rt.options.access.can(viewer, "manage", dashboard);
		if (!can)
			throw new HttpError(
				403,
				"FORBIDDEN",
				"That version has a different lock; restoring it needs manage.",
			);
	}
}
