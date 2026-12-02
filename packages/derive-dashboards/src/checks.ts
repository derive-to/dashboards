import {
	type Command,
	type Control,
	controlFieldIssues,
	controlFieldOffers,
	type Doc,
	type Issue,
	lockChanged,
	type Offer,
	type Principal,
	parseMemberId,
	QueryReferenceError,
	type Resource,
	resolveDimension,
	runningLock,
	type StoredLockEntry,
	toWire,
	type Viewer,
	type Widget,
} from "@derive-to/dashboards-core";
import { authorizeFree, authorizeReads, readsOf, refuseSensitive } from "./authorize";
import { editorOf, storedId, storeFor } from "./editing";
import type { Runtime } from "./execute";
import { allows, allowsEach, asksOnEveryRead } from "./grant";
import { HttpError } from "./http";
import { dashboardResource } from "./owner";

/**
 * The checks an edit passes: every query, filter and lock readable by the editor (the host's
 * `can` on what a query or a filter reads, and the sensitive rule on all three), and a lock
 * changed only with `manage`.
 */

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
 * One query an editor brings: it resolves against the model, the host grants them `view` on
 * every source and member it reads, and it reads no member the sensitive rule keeps from them.
 */
async function checkQuery(rt: Runtime, viewer: Viewer, query: Parameters<typeof toWire>[0]) {
	const wire = wireOf(query);
	await authorizeFree(rt.options, viewer, wire);
	refuseSensitive(rt.options, viewer, readsOf(rt.options, wire).members);
}

/**
 * The lock entries an editor brings: each a filter they could test rows with, so none reads a
 * member the sensitive rule keeps from them; and where the host asks on every read
 * (the host's `everyRead`), they need `view` on what it reads, as for any filter of their own. A
 * person who only reads a locked dashboard is not asked: its lock is its author's, the same for
 * everyone, and they cannot change it.
 */
async function checkLocks(rt: Runtime, viewer: Viewer, entries: readonly StoredLockEntry[]) {
	for (const entry of entries) {
		const { on, filter } = runningLock(entry);
		const reads = readsOf(rt.options, {
			kind: "aggregate",
			source: on,
			measures: [],
			filters: filter,
		});
		refuseSensitive(rt.options, viewer, reads.members);
		// oxlint-disable-next-line no-await-in-loop -- one check per entry, in order
		if (asksOnEveryRead(rt.options.access)) await authorizeReads(rt.options, viewer, reads);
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
	for (const query of queries) await checkQuery(rt, viewer, query);
	await checkLocks(
		rt,
		viewer,
		commands.flatMap((c) => (c.type === "lock.set" ? [c.entry] : [])),
	);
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

/** What the host has said of members so far in one check, by id: each is asked of it once. */
type Granted = ReadonlyMap<string, boolean>;

/**
 * The members a refusal of these controls may name that this editor may read: the field a typo
 * most likely meant, or a name that is a measure. The host is asked only when a filter has a
 * problem, and only about the few members such a refusal could name (`controlFieldOffers`),
 * never about every member of the model, nor again about one it has answered for (`granted`):
 * a valid edit costs no extra grants, and a mistyped one a handful.
 */
async function readableOffers(
	rt: Runtime,
	viewer: Viewer,
	at: { placed: readonly Placed[]; granted: Granted },
): Promise<Offer> {
	const { model, access } = rt.options;
	const asked = { access, viewer, verb: "view" as const };
	const controls = at.placed.map(({ control }) => control);
	const offers = controlFieldOffers(controls, model).filter((id) => !at.granted.has(id));
	const sources = [...new Set(offers.flatMap((id) => parseMemberId(id)?.source ?? []))];
	const seen = await allowsEach(
		asked,
		sources.map((id) => ({ kind: "source", id })),
	);
	const open = new Set(sources.filter((_name, i) => seen[i] === true));
	const ids = offers.filter((id) => open.has(parseMemberId(id)?.source ?? ""));
	const answers = await allowsEach(
		asked,
		ids.map((id) => ({ kind: "member", id })),
	);
	const readable = new Set(ids.filter((_id, i) => answers[i] === true));
	return (id) => readable.has(id) || at.granted.get(id) === true;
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

/** The fields among `fields` the model has, each once, in the order first named. */
const knownFields = (rt: Runtime, fields: readonly string[]) =>
	[...new Set(fields)].filter((member) => {
		const source = parseMemberId(member)?.source;
		return source !== undefined && resolveDimension(rt.options.model, source, member) !== undefined;
	});

/**
 * Whether the editor may read each field named, by id. The host is asked about the fields
 * together (`allowsEach`): its check may read its own database, and a document names many
 * fields, so asked in turn a save waited for each answer.
 */
async function grantsOf(rt: Runtime, viewer: Viewer, fields: readonly string[]): Promise<Granted> {
	const known = knownFields(rt, fields);
	const answers = await allowsEach(
		{ access: rt.options.access, viewer, verb: "view" },
		known.map((id) => ({ kind: "member", id })),
	);
	return new Map(known.map((id, i) => [id, answers[i] === true]));
}

/**
 * Every filter an edit adds narrows a field the model has, that the editor may read, and that
 * could ever apply (`controlFieldIssues`): a filter on a field that does not exist would never
 * apply, and one on a hidden field would show its values. Read access is asked first (the
 * host's `can`, then the sensitive rule), so a refusal never describes a field the editor may
 * not read. The first field refused in the
 * order named is the one reported, whichever answer came first, so the same edit is always
 * refused for the same field. A wrong field refuses the edit as EDIT_REFUSED, each issue
 * CONTROL_FIELD at its place, as a code dashboard is refused at start.
 */
async function checkFilters(rt: Runtime, viewer: Viewer, placed: readonly Placed[]) {
	const granted = await grantsOf(rt, viewer, filterFields(placed));
	const refused = [...granted].find(([, may]) => !may)?.[0];
	if (refused !== undefined)
		throw new HttpError(403, "FORBIDDEN", `A filter on "${refused}" needs view on it.`);
	refuseSensitive(rt.options, viewer, [...granted.keys()]);
	// Nothing wrong is the usual case, and is known without asking the host anything more.
	if (placedIssues(rt, placed).length === 0) return;
	// Something is: it is said with the name a typo most likely meant, which is offered only
	// when this editor may read it, and so only now asked of the host.
	const issues = placedIssues(rt, placed, await readableOffers(rt, viewer, { placed, granted }));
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
	for (const query of queries) await checkQuery(rt, viewer, query);
	// A lock that comes back with the document is theirs to answer for, as if they had set it.
	if (current === undefined || lockChanged(current, doc))
		await checkLocks(rt, viewer, doc.scope.lock ?? []);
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
