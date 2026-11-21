import {
	type Command,
	type Control,
	controlFieldIssues,
	type Doc,
	type Issue,
	lockChanged,
	type Offer,
	type Principal,
	parseMemberId,
	QueryReferenceError,
	type Resource,
	resolveDimension,
	sourceOf,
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
		commands.flatMap((c, at) =>
			c.type === "control.add" ? [{ control: c.control, path: ["commands", at, "control"] }] : [],
		),
	);
	if (commands.some((c) => c.type === "lock.set" || c.type === "lock.remove")) {
		const can = await allows(rt.options.access, viewer, "manage", dashboard);
		if (!can) throw new HttpError(403, "FORBIDDEN", "Changing a dashboard's lock needs manage.");
	}
}

/** A control an edit brings, and where it is in the edit's body. */
type Placed = { control: Control; path: Issue["path"] };

/** Every field the filters among `placed` name. */
const filterFields = (placed: readonly Placed[]) =>
	placed.flatMap(({ control: c }) => (c.kind === "filter" ? [c.member, ...(c.also ?? [])] : []));

/**
 * The fields of the sources `fields` name that this editor may read, for naming the one a typo
 * meant: asked of the host only when a filter has a problem, so a valid edit costs no extra grants.
 */
async function readableFields(
	rt: Runtime,
	viewer: Viewer,
	fields: readonly string[],
): Promise<Offer> {
	const { model, access } = rt.options;
	const named = [...new Set(fields.flatMap((id) => parseMemberId(id)?.source ?? []))];
	const seen = await Promise.all(
		named.map((id) => allows(access, viewer, "view", { kind: "source", id })),
	);
	const ids = named
		.filter((_name, i) => seen[i] === true)
		.flatMap((name) =>
			Object.keys(sourceOf(model, name)?.dimensions ?? {}).map((f) => `${name}.${f}`),
		);
	const granted = await Promise.all(
		ids.map((id) => allows(access, viewer, "view", { kind: "member", id })),
	);
	const readable = new Set(ids.filter((_id, i) => granted[i] === true));
	return (id) => readable.has(id);
}

/** What is wrong with each placed control's fields, at its place in the edit. */
function placedIssues(rt: Runtime, placed: readonly Placed[], offer?: Offer): Issue[] {
	return placed.flatMap(({ control, path }) =>
		controlFieldIssues([control], rt.options.model, offer).map((found) => ({
			...found,
			path: [...path, ...found.path.slice(1)],
		})),
	);
}

/**
 * Every filter an edit adds narrows a field the model has, that the editor may read, and that
 * could ever apply (`controlFieldIssues`): a filter on a field that does not exist would never
 * apply, and one on a hidden field would show its values. Read access is asked first, so a
 * refusal never describes a field the editor may not read. A wrong field refuses the edit as
 * EDIT_REFUSED, each issue CONTROL_FIELD at its place, as a code dashboard is refused at start.
 */
async function checkFilters(rt: Runtime, viewer: Viewer, placed: readonly Placed[]) {
	const fields = filterFields(placed);
	for (const member of fields) {
		const source = parseMemberId(member)?.source;
		if (source === undefined || resolveDimension(rt.options.model, source, member) === undefined)
			continue;
		// oxlint-disable-next-line no-await-in-loop -- one check per filter, in order
		const can = await allows(rt.options.access, viewer, "view", { kind: "member", id: member });
		if (!can) throw new HttpError(403, "FORBIDDEN", `A filter on "${member}" needs view on it.`);
	}
	if (placedIssues(rt, placed).length === 0) return;
	const issues = placedIssues(rt, placed, await readableFields(rt, viewer, fields));
	const [first] = issues;
	if (first !== undefined) throw new HttpError(400, "EDIT_REFUSED", first.message, { issues });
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
	await checkFilters(
		rt,
		viewer,
		doc.controls.map((control, at) => ({ control, path: ["controls", at] })),
	);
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
