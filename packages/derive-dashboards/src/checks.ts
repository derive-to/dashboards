import {
	type Command,
	type Control,
	canonical,
	controlFieldIssues,
	controlFieldOffers,
	type Doc,
	type Issue,
	lockChanged,
	type Offer,
	type Principal,
	parseMemberId,
	QueryReferenceError,
	queryClosure,
	type Resource,
	resolveDimension,
	runningLock,
	type StoredLockEntry,
	toWire,
	type Viewer,
	type Widget,
	type WireQuery,
} from "@derive-to/dashboards-core";
import {
	type Asked,
	authorizeFree,
	authorizeReads,
	ownersOf,
	readsOf,
	refuseSensitive,
	withoutSensitive,
} from "./authorize";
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
 * One query an editor brings, as the engine reads it: it resolves against the model, the host
 * grants them `view` on every source and member it reads (asked whether or not it asks on every
 * read: nobody builds on what they may not see), and it passes what reading it would
 * (`checkReads`): no member the sensitive rule keeps from them, and where the host asks on every
 * read, what a `ref` in it reads through its join too. The host is asked about each once.
 */
async function checkBuilt(rt: Runtime, viewer: Viewer, wire: WireQuery) {
	const asked: Asked = new Map();
	await authorizeFree(rt.options, viewer, wire, asked);
	await checkReads(rt, viewer, wire, asked);
}

/** One stored query an editor brings (`checkBuilt`); one that names a missing formula part is refused. */
const checkQuery = (rt: Runtime, viewer: Viewer, query: Parameters<typeof toWire>[0]) =>
	checkBuilt(rt, viewer, wireOf(query));

/**
 * What a person answers for under their access as it is now: nothing in `query` reads a member
 * the sensitive rule keeps from them, and, where the host asks on every read (the host's
 * `everyRead`), they have `view` on each source and member it reads. A name the model does not
 * have reads nothing, and is left to the check that says so.
 */
async function checkReads(rt: Runtime, viewer: Viewer, query: WireQuery, asked?: Asked) {
	const reads = readsOf(rt.options, query);
	refuseSensitive(rt.options, viewer, reads.members);
	if (asksOnEveryRead(rt.options.access))
		await authorizeReads(rt.options, viewer, { ...reads, asked });
}

/** A filter on one source, as a query that reads only what the filter reads. */
const filterRead = (entry: StoredLockEntry): WireQuery => {
	const { on, filter } = runningLock(entry);
	return { kind: "aggregate", source: on, measures: [], filters: filter };
};

/** A dashboard's own filter for each source (`scope.bySource`), each as a filter on that source. */
const scopeEntries = (doc: Doc): StoredLockEntry[] =>
	Object.entries(doc.scope.bySource).map(([on, filter]) => ({ id: on, on, filter }));

/**
 * A filter an editor brings as one every tile of its source is narrowed by: one of their own,
 * checked as a query that reads what it reads (`checkBuilt`).
 */
const checkFilter = (rt: Runtime, viewer: Viewer, entry: StoredLockEntry) =>
	checkBuilt(rt, viewer, filterRead(entry));

/**
 * The lock entries an editor brings: each a filter they could test rows with, so none reads a
 * member the sensitive rule keeps from them; and where the host asks on every read
 * (the host's `everyRead`), they need `view` on what it reads, as for any filter of their own. A
 * person who only reads a locked dashboard is not asked: its lock is its author's, the same for
 * everyone, and they cannot change it.
 */
async function checkLocks(rt: Runtime, viewer: Viewer, entries: readonly StoredLockEntry[]) {
	// oxlint-disable-next-line no-await-in-loop -- one check per entry, in order
	for (const entry of entries) await checkReads(rt, viewer, filterRead(entry));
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
	// Never a member the sensitive rule keeps from this editor: a refusal that said such a name
	// is a measure, or offered it for a typo, would say that it exists and what kind it is.
	const offers = withoutSensitive(rt.options, viewer, controlFieldOffers(controls, model)).filter(
		(id) => !at.granted.has(id),
	);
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

/** A filter on one field, as a query that reads only what the filter reads. */
function fieldRead(field: string): WireQuery {
	const source = parseMemberId(field)?.source ?? "";
	return { kind: "aggregate", source, measures: [], dimensions: [{ id: "d1", member: field }] };
}

/**
 * The members a filter on a field reads, by the id each one's own source declares it under: the
 * field itself first (`person.name` for `task.owner.name`), then the name it is shown as. These
 * are what the host is asked about, never the spelling a filter names a field by.
 */
function fieldMembers(rt: Runtime, field: string): string[] {
	const { members } = queryClosure(rt.options.model, fieldRead(field));
	const [own] = ownersOf(rt.options, [field]);
	return [...members.filter((id) => id === own), ...members.filter((id) => id !== own)];
}

/** What the host said of the members the fields read, and the first field it refuses, with the member. */
type Grants = { granted: Granted; refused?: { field: string; member: string } };

/**
 * Whether the editor may read each field named, by the declared members it reads
 * (`fieldMembers`). The host is asked about the members together (`allowsEach`), each once: its
 * check may read its own database, and a document names many fields, so asked in turn a save
 * waited for each answer.
 */
async function grantsOf(rt: Runtime, viewer: Viewer, fields: readonly string[]): Promise<Grants> {
	const read = knownFields(rt, fields).map((field) => ({
		field,
		members: fieldMembers(rt, field),
	}));
	const members = [...new Set(read.flatMap(({ members: ids }) => ids))];
	const answers = await allowsEach(
		{ access: rt.options.access, viewer, verb: "view" },
		members.map((id) => ({ kind: "member", id })),
	);
	const granted = new Map(members.map((id, i) => [id, answers[i] === true]));
	const refused = read.flatMap(({ field, members: ids }) => {
		const member = ids.find((id) => granted.get(id) !== true);
		return member === undefined ? [] : [{ field, member }];
	})[0];
	return { granted, ...(refused === undefined ? {} : { refused }) };
}

/** A filter refused for a member its field reads: named by the field, and by the member when it is another. */
const filterRefusal = ({ field, member }: { field: string; member: string }) =>
	new HttpError(
		403,
		"FORBIDDEN",
		field === member
			? `A filter on "${field}" needs view on it.`
			: `A filter on "${field}" needs view on "${member}".`,
	);

/**
 * Every filter an edit adds narrows a field the model has, that the editor may read, and that
 * could ever apply (`controlFieldIssues`): a filter on a field that does not exist would never
 * apply, and one on a hidden field would show its values. Read access is asked first (the
 * host's `can`, then the sensitive rule), by the member each field's own source declares, so a
 * refusal never describes a field the editor may not read, and a field named through a join is
 * asked about as the joined source's own. The first field refused in the
 * order named is the one reported, whichever answer came first, so the same edit is always
 * refused for the same field. A wrong field refuses the edit as EDIT_REFUSED, each issue
 * CONTROL_FIELD at its place, as a code dashboard is refused at start.
 */
async function checkFilters(rt: Runtime, viewer: Viewer, placed: readonly Placed[]) {
	const fields = filterFields(placed);
	const { granted, refused } = await grantsOf(rt, viewer, fields);
	if (refused !== undefined) throw filterRefusal(refused);
	// oxlint-disable-next-line no-await-in-loop -- one check per field, in the order named
	for (const field of knownFields(rt, fields)) await checkReads(rt, viewer, fieldRead(field));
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
 * may read, its own filter for each source (`scope.bySource`) too, since every tile of that
 * source is narrowed by it; and if its lock differs from the current one, they need `manage`,
 * exactly as if they had made those changes by hand.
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
	// oxlint-disable-next-line no-await-in-loop -- one check per source's filter, in order
	for (const entry of scopeEntries(doc)) await checkFilter(rt, viewer, entry);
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

const same = (a: unknown, b: unknown) => canonical(a ?? null) === canonical(b ?? null);

/** The entries of `after` that `before` does not have exactly: those added or changed. */
const changedEntries = <T>(before: readonly T[], after: readonly T[]): T[] =>
	after.filter((entry) => !before.some((had) => same(had, entry)));

/** The lock entries of a document that another does not have exactly; all of them when there is no other. */
const changedLock = (from: Doc | undefined, to: Doc): StoredLockEntry[] =>
	changedEntries(from?.scope.lock ?? [], to.scope.lock ?? []);

/**
 * What a document reads that another does not read in exactly the same way: every query of a
 * widget that is new or whose queries changed, every field of a filter control that is new or
 * changed, and every lock entry and source filter that is new or changed. With no other
 * document, everything it reads.
 */
function changedReads(rt: Runtime, from: Doc | undefined, to: Doc): WireQuery[] {
	const widgets = Object.entries(to.widgets)
		.filter(([id, widget]) => !same(from?.widgets[id]?.queries, widget.queries))
		.flatMap(([, widget]) => Object.values(widget.queries).map((query) => wireOf(query)));
	const fields = filterFields(
		changedEntries(from?.controls ?? [], to.controls).map((control) => ({ control, path: [] })),
	);
	const filtered = knownFields(rt, fields).map((field) => fieldRead(field));
	const filters = [
		...changedLock(from, to),
		...changedEntries(from === undefined ? [] : scopeEntries(from), scopeEntries(to)),
	].map((entry) => filterRead(entry));
	return [...widgets, ...filtered, ...filters];
}

/**
 * A document about to be committed in a person's name (a publish, a draft moved onto a newer
 * version): what it changes from the document it is committed over (`from`; none for a new
 * dashboard) is checked under their access as it is now, the sensitive rule always and the
 * host's `can` where it asks on every read. Each edit was checked when it was made; this holds
 * when it was made before the rules were these, or before its author lost access. The refusal
 * names the member, nothing is written, and the draft stays as it is.
 */
export async function checkCommitted(
	rt: Runtime,
	viewer: Viewer,
	docs: { from: Doc | undefined; to: Doc },
) {
	// oxlint-disable-next-line no-await-in-loop -- one check per read, in order
	for (const read of changedReads(rt, docs.from, docs.to)) await checkReads(rt, viewer, read);
}

/**
 * A draft read by its author: the lock entries it changed from the document it is a draft of
 * are the author's own filters, so they are checked as a lock they set is (`checkLocks`). An
 * entry the draft leaves as published is not: a reader is not asked about a dashboard's lock.
 * (The draft's filter for a source is in every tile's own query, and is checked with it.)
 */
export async function checkDraftLock(
	rt: Runtime,
	viewer: Viewer,
	docs: { from: Doc | undefined; to: Doc },
) {
	await checkLocks(rt, viewer, changedLock(docs.from, docs.to));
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
