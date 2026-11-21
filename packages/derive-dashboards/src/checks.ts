import {
	type Command,
	type Control,
	controlFieldIssues,
	type Doc,
	lockChanged,
	type Principal,
	parseMemberId,
	QueryReferenceError,
	type Resource,
	resolveDimension,
	toWire,
	type Viewer,
	type Widget,
} from "@derive-to/dashboards-core";
import { authorizeFree } from "./authorize";
import { editorOf, storedId, storeFor } from "./editing";
import type { Runtime } from "./execute";
import { allows } from "./grant";
import { HttpError } from "./http";
import { dashboardResource } from "./owner";

/** The checks an edit passes: every query readable by the editor, a lock changed only with `manage`. */

type User = Principal & { viewer: Viewer };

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
	await checkFilters(
		rt,
		viewer,
		commands.flatMap((c) => (c.type === "control.add" ? [c.control] : [])),
	);
	if (commands.some((c) => c.type === "lock.set" || c.type === "lock.remove")) {
		const can = await allows(rt.options.access, viewer, "manage", dashboard);
		if (!can) throw new HttpError(403, "FORBIDDEN", "Changing a dashboard's lock needs manage.");
	}
}

/**
 * Every filter a batch adds narrows a field the model has and the editor may read: a filter on
 * a field that does not exist would never apply, and one on a hidden field would show its values.
 */
async function checkFilters(rt: Runtime, viewer: Viewer, controls: readonly Control[]) {
	const members = controls.flatMap((c) =>
		c.kind === "filter" ? [c.member, ...(c.also ?? [])] : [],
	);
	for (const member of members) {
		const ref = parseMemberId(member);
		const known =
			ref !== undefined && resolveDimension(rt.options.model, ref.source, member) !== undefined;
		if (!known)
			throw new HttpError(
				400,
				"QUERY_REFERENCE",
				`A filter names "${member}", which is not a field of the model.`,
			);
		// oxlint-disable-next-line no-await-in-loop -- one check per filter, in order
		const can = await allows(rt.options.access, viewer, "view", { kind: "member", id: member });
		if (!can) throw new HttpError(403, "FORBIDDEN", `A filter on "${member}" needs view on it.`);
	}
	// The same field named on other sources must be one that could ever apply (`controlFieldIssues`).
	const [unfit] = controlFieldIssues(controls, rt.options.model);
	if (unfit !== undefined) throw new HttpError(400, "QUERY_REFERENCE", unfit.message);
}

/** Widgets brought back whole (a put-back on review): every query in them must be one the editor may read. */
export async function checkWidgets(
	rt: Runtime,
	viewer: Viewer,
	dashboard: Resource,
	widgets: readonly Widget[],
) {
	const commands = widgets.map(
		(widget, i): Command => ({
			commandId: String(i),
			type: "widget.add",
			tab: "",
			id: String(i),
			widget,
			at: { x: 0, y: 0, w: 1, h: 1 },
		}),
	);
	await checkCommands(rt, viewer, dashboard, commands);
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
	await checkFilters(rt, viewer, doc.controls);
	if (current !== undefined && lockChanged(current, doc)) {
		const can = await allows(rt.options.access, viewer, "manage", dashboard);
		if (!can)
			throw new HttpError(
				403,
				"FORBIDDEN",
				"That version has a different lock; restoring it needs manage.",
			);
	}
}

/**
 * An earlier published version of a dashboard: the one rule for reading one, whether to
 * preview it, run its tiles or copy it. It needs `edit`, and `manage` when its lock differs
 * from the current one, so it never shows more than the person could see by restoring it.
 */
export async function versionDoc(
	rt: Runtime,
	request: Request,
	user: User,
	ref: { dashboardId: string; version: number },
) {
	const resource = await dashboardResource(rt.options, request, user, ref.dashboardId);
	if (!(await allows(rt.options.access, user.viewer, "edit", resource)))
		throw new HttpError(403, "FORBIDDEN", "Reading an earlier version needs edit.");
	const id = await storedId(rt, request, user, ref.dashboardId);
	const store = storeFor(rt, request);
	const { tenant } = editorOf(user);
	const old = id === null ? null : await store.getVersion({ tenant, id, version: ref.version });
	if (id === null)
		throw new HttpError(404, "NOT_FOUND", `"${ref.dashboardId}" has no published versions.`);
	if (old === null)
		throw new HttpError(
			404,
			"NOT_FOUND",
			`There is no version ${String(ref.version)} of "${ref.dashboardId}".`,
		);
	const current = await store.get({ tenant, ref: { id } });
	const lockDiffers = current !== null && lockChanged(current.doc, old.doc);
	if (lockDiffers && !(await allows(rt.options.access, user.viewer, "manage", resource)))
		throw new HttpError(
			403,
			"FORBIDDEN",
			"That version has a different lock; seeing it needs manage.",
		);
	return old;
}
