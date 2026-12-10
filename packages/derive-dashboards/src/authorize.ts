import {
	type Closure,
	columnOwners,
	type DashOptions,
	membersShowing,
	type Offer,
	type Principal,
	parseMemberId,
	queryClosure,
	type Resource,
	sensitiveIndex,
	sourceOf,
	type Viewer,
	type WireFilter,
	type WireQuery,
} from "@derive-to/dashboards-core";
import { drillOwner } from "@derive-to/dashboards-core/internal";
import { allows, allowsEach, allowsSensitive, asksOnEveryRead } from "./grant";
import { HttpError } from "./http";

/**
 * What the host has answered so far in one request, by resource: each source and member is
 * asked of it once, however many queries of the request read it.
 */
export type Asked = Map<string, Promise<boolean>>;

/** A source or a member: what the host is asked `view` on for a read. */
type Read = Extract<Resource, { kind: "source" | "member" }>;

const askedAs = (resource: Read) => `${resource.kind}:${resource.id}`;

/** Whether the host grants `view` on a source or a member, asked once per request (`asked`). */
export function mayView(
	options: DashOptions,
	viewer: Viewer,
	resource: Read,
	asked?: Asked,
): Promise<boolean> {
	const key = askedAs(resource);
	const known = asked?.get(key);
	if (known !== undefined) return known;
	const answer = allows(options.access, viewer, "view", resource);
	asked?.set(key, answer);
	return answer;
}

/**
 * `mayView` for each of `resources`, in their order, for a check that names many at once (a
 * document's filters): those the host has not answered for in this request are asked together,
 * at most sixteen at a time (`allowsEach`), each once, and their answers kept in `asked`.
 */
export async function mayViewEach(
	options: DashOptions,
	viewer: Viewer,
	resources: readonly Read[],
	asked: Asked,
): Promise<boolean[]> {
	const fresh = [
		...new Map(
			resources.filter((r) => !asked.has(askedAs(r))).map((r) => [askedAs(r), r]),
		).values(),
	];
	const answers = await allowsEach({ access: options.access, viewer, verb: "view" }, fresh);
	for (const [at, resource] of fresh.entries())
		asked.set(askedAs(resource), Promise.resolve(answers[at] === true));
	return Promise.all(resources.map((resource) => mayView(options, viewer, resource, asked)));
}

/**
 * The members of the host's model that answer for the members read (`drillOwner`), each once:
 * a member the host declared is itself, a field a drill adds is the declared member it stands
 * for, and one that needs no owner (a drill's row count) is left out. The host is asked about
 * these, never about a name it did not write.
 */
export function ownersOf(options: DashOptions, members: readonly string[]): string[] {
	return [...new Set(members.flatMap((id) => drillOwner(options.model, id) ?? []))];
}

/**
 * The sensitive rule of each model a server reads (its own, and the one a drill reads), worked
 * out once: which marked members every member answers to. A model is never changed once the
 * server has started, so the answer is kept for as long as the model is.
 */
const INDEXES = new WeakMap<DashOptions["model"], ReturnType<typeof sensitiveIndex>>();
function indexOf(model: DashOptions["model"]) {
	const known = INDEXES.get(model) ?? sensitiveIndex(model);
	INDEXES.set(model, known);
	return known;
}

/**
 * What the host's `sensitive` has said of each marked member so far in one listing: its answer,
 * or what it threw. One marked member answers for every member that shows its column, so a
 * listing of them all asks about it once, and a function that throws is called once.
 */
export type AskedSensitive = Map<string, { allowed: boolean } | { threw: unknown }>;

/** Whether the host lets this viewer read a marked member, asked once where `asked` is kept. */
function allowedSensitive(
	options: DashOptions,
	viewer: Viewer,
	owner: string,
	asked?: AskedSensitive,
): boolean {
	const known = asked?.get(owner);
	if (known !== undefined && "threw" in known) throw known.threw;
	if (known !== undefined) return known.allowed;
	try {
		const allowed = allowsSensitive(options.access, viewer, owner);
		asked?.set(owner, { allowed });
		return allowed;
	} catch (error) {
		asked?.set(owner, { threw: error });
		throw error;
	}
}

/**
 * The first of `members` the sensitive rule keeps from this viewer: one that answers to a
 * member the model marks sensitive (itself, or one whose column it shows) which the host's
 * `sensitive` does not allow them. A principal with no viewer (a public link) reads none.
 */
function refusedSensitive(
	options: DashOptions,
	viewer: Viewer | undefined,
	members: readonly string[],
	asked?: AskedSensitive,
): string | undefined {
	const index = indexOf(options.model);
	return ownersOf(options, members).find((id) => {
		const owners = index.get(id) ?? [];
		if (owners.length === 0) return false;
		return (
			viewer === undefined ||
			!owners.every((owner) => allowedSensitive(options, viewer, owner, asked))
		);
	});
}

/**
 * The members a viewer may read under the sensitive rule: `members` without those it keeps from
 * them. With `asked`, the host is asked about each marked member once across calls.
 */
export function withoutSensitive(
	options: DashOptions,
	viewer: Viewer,
	members: readonly string[],
	asked?: AskedSensitive,
): string[] {
	return members.filter((id) => refusedSensitive(options, viewer, [id], asked) === undefined);
}

/**
 * Refused when any of `members` is one the sensitive rule keeps from this viewer (none, for a
 * principal without one): the one check every read and every edit passes, whichever way a
 * member is named.
 */
export function refuseSensitive(
	options: DashOptions,
	viewer: Viewer | undefined,
	members: readonly string[],
): void {
	const refused = refusedSensitive(options, viewer, members);
	if (refused !== undefined) throw new HttpError(403, "FORBIDDEN", `"${refused}" is sensitive.`);
}

/** `refuseSensitive` for whoever a request runs as. */
export function checkSensitiveMembers(
	options: DashOptions,
	principal: Principal,
	members: readonly string[],
): void {
	refuseSensitive(options, principal.channel === "user" ? principal.viewer : undefined, members);
}

/**
 * The closure of a query, refused with every problem when it is not valid. The message is the
 * first problem itself, so a person or an agent reads the fix without opening the issues.
 */
function closureOf(options: DashOptions, query: WireQuery, offer?: Offer) {
	const closure = queryClosure(options.model, query, offer);
	const [first, ...rest] = closure.issues;
	if (first !== undefined) {
		const more = rest.length === 0 ? "" : ` (and ${rest.length} more)`;
		throw new HttpError(400, "QUERY_INVALID", `${first.message}${more}`, {
			issues: closure.issues,
		});
	}
	return closure;
}

/**
 * Every form of query, by reference or free: no member the sensitive rule keeps from this
 * principal, read any way (grouped by, filtered by, ordered by, measured).
 */
export function checkSensitive(options: DashOptions, principal: Principal, query: WireQuery): void {
	checkSensitiveMembers(options, principal, closureOf(options, query).members);
}

/**
 * The members of a query's source this viewer may read, for naming the one a typo meant: asked
 * of the host only when the query has a problem, so a valid query costs no extra grants.
 */
export async function readableOffer(
	options: DashOptions,
	viewer: Viewer,
	query: WireQuery,
): Promise<Offer | undefined> {
	if (queryClosure(options.model, query).issues.length === 0) return undefined;
	const source = options.model.sources[query.source];
	if (source === undefined) return undefined;
	if (!(await allows(options.access, viewer, "view", { kind: "source", id: query.source })))
		return undefined;
	const ids = [...Object.keys(source.measures), ...Object.keys(source.dimensions)].map(
		(name) => `${query.source}.${name}`,
	);
	const granted = await Promise.all(
		ids.map((id) => allows(options.access, viewer, "view", { kind: "member", id })),
	);
	const readable = new Set(ids.filter((_id, i) => granted[i] === true));
	return (id) => readable.has(id);
}

/** The sources and members a read names, by the ids the host is asked about. */
export type Reads = { sources: readonly string[]; members: readonly string[] };

/** The resources the host is asked `view` on for some reads: each source, and each member's owner. */
export const asksFor = (options: DashOptions, reads: Reads): Read[] => [
	...reads.sources.map((id) => ({ kind: "source" as const, id })),
	...ownersOf(options, reads.members).map((id) => ({ kind: "member" as const, id })),
];

/**
 * The first source or member of some reads the host does not grant this viewer `view` on, if
 * any: sources first, then members, in the order given, whichever answer came first.
 */
export async function refusedRead(
	options: DashOptions,
	viewer: Viewer,
	reads: Reads & { asked?: Asked | undefined },
): Promise<Read | undefined> {
	const checks = asksFor(options, reads);
	const answers = await Promise.all(checks.map((r) => mayView(options, viewer, r, reads.asked)));
	return checks.find((_r, i) => answers[i] !== true);
}

/** A read refused for a source or a member the host does not grant: named as the host declares it. */
export const readRefusal = (refused: Read) =>
	new HttpError(403, "FORBIDDEN", `You cannot read the ${refused.kind} "${refused.id}".`);

/** Refused unless the host grants this viewer `view` on each source and each member's owner. */
export async function authorizeReads(
	options: DashOptions,
	viewer: Viewer,
	reads: Reads & { asked?: Asked | undefined },
): Promise<void> {
	const refused = await refusedRead(options, viewer, reads);
	if (refused !== undefined) throw readRefusal(refused);
}

/**
 * A free query (the widget builder's preview, an agent's question) is a different grant from viewing a dashboard: the
 * viewer needs `view` on every source and every member it reads.
 */
export async function authorizeFree(
	options: DashOptions,
	viewer: Viewer,
	query: WireQuery,
	asked?: Asked,
): Promise<void> {
	const closure = closureOf(options, query, await readableOffer(options, viewer, query));
	await authorizeReads(options, viewer, { ...closure, asked });
}

/**
 * The reader's own access, where the host asks for it on every read (the host's `everyRead`): the
 * person reading needs `view` on each source and member, as for a free query, whoever built the
 * dashboard. Without the option nothing is asked here, and a dashboard's own tiles run under
 * `view` on the dashboard. A principal with no viewer has nobody to ask about, and reads nothing.
 */
export async function admitReader(
	options: DashOptions,
	principal: Principal,
	reads: Reads & { asked?: Asked | undefined },
): Promise<void> {
	if (!asksOnEveryRead(options.access)) return;
	if (principal.channel !== "user")
		throw new HttpError(403, "FORBIDDEN", "Reading here needs a signed-in viewer.");
	await authorizeReads(options, principal.viewer, reads);
}

/**
 * How the host's members read a source's key: the members whose answers show a key column, and
 * the marked members that make one sensitive, whichever way they read it (a count of its
 * different values marks it and shows none of it). Worked out once for each model and source.
 */
type KeyReads = { showing: readonly string[]; owners: readonly string[] };
const KEYS = new WeakMap<DashOptions["model"], Map<string, KeyReads>>();
function keyReads(model: DashOptions["model"], source: string): KeyReads {
	const known = KEYS.get(model) ?? new Map<string, KeyReads>();
	KEYS.set(model, known);
	const found = known.get(source);
	if (found !== undefined) return found;
	const key = sourceOf(model, source)?.key ?? [];
	const reads = {
		showing: [...new Set(key.flatMap((column) => membersShowing(model, source, column)))],
		owners: [...new Set(key.flatMap((column) => columnOwners(model, source, column)))],
	};
	known.set(source, reads);
	return reads;
}

/**
 * The members of the host's model that show a source's key columns. A page of a source's rows
 * is ordered by its key last, whatever else orders it, so a row's place follows the key's
 * values: whoever is kept from a member that shows them is kept from the rows.
 */
export function keyMembers(options: DashOptions, source: string): readonly string[] {
	return keyReads(options.model, source).showing;
}

/**
 * The marked members that make a source's key sensitive, however each reads it: a viewer the
 * host does not allow every one of them is kept from the rows, since no member need show a key
 * for its order to tell its values.
 */
export function keyOwners(options: DashOptions, source: string): readonly string[] {
	return keyReads(options.model, source).owners;
}

/**
 * Whether either rule keeps this principal from some reads: the sensitive rule from a member,
 * or, where the host asks on every read, its `can` from a source or a member (asked once per
 * request, `asked`). For a place that says so in its own words, not by a refusal.
 */
async function keptFromReads(
	options: DashOptions,
	principal: Principal,
	reads: Reads & { asked?: Asked | undefined },
): Promise<boolean> {
	const viewer = principal.channel === "user" ? principal.viewer : undefined;
	if (refusedSensitive(options, viewer, reads.members) !== undefined) return true;
	if (!asksOnEveryRead(options.access)) return false;
	if (viewer === undefined) return true;
	return (await refusedRead(options, viewer, reads)) !== undefined;
}

/** Whether either rule keeps this principal from any of `members`, each asked about as itself. */
export function keptFrom(
	options: DashOptions,
	principal: Principal,
	members: readonly string[],
	asked?: Asked,
): Promise<boolean> {
	return keptFromReads(options, principal, { sources: [], members, asked });
}

/**
 * Whether either rule keeps this principal from fields of a source, read as a page of its rows
 * reads the fields it lists or is ordered by (`readsOf`): each with the name it is shown as,
 * and what a `ref` reads through its join. So what this says of a field is what reading it
 * would: a reader told its rows open is not then refused them for what a field of theirs reads
 * on another source.
 */
export function keptFromFields(
	options: DashOptions,
	principal: Principal,
	read: { source: string; fields: readonly string[] },
	asked?: Asked,
): Promise<boolean> {
	const reads = readsOf(options, fieldsRead(read.source, read.fields));
	return keptFromReads(options, principal, { ...reads, asked });
}

/**
 * Whether either rule keeps this principal from a source's rows by its key: the sensitive rule,
 * for a key column however it was marked (`keyOwners`) and for the members that show it; or,
 * where the host asks on every read, its `can` on those members.
 */
export function keptFromKey(
	options: DashOptions,
	principal: Principal,
	source: string,
	asked?: Asked,
): Promise<boolean> {
	const viewer = principal.channel === "user" ? principal.viewer : undefined;
	// A count of a key's different values marks the key and shows none of it: it is a matter
	// for the sensitive rule alone, and `can` is asked only about the members that show the key.
	if (refusedSensitive(options, viewer, keyOwners(options, source)) !== undefined)
		return Promise.resolve(true);
	return keptFrom(options, principal, keyMembers(options, source), asked);
}

/** Everything a closure names: what the query reads, and what its refs read through their joins. */
const everyRead = (closure: Closure): Reads => ({
	sources: [...new Set([...closure.sources, ...closure.joined.sources])],
	members: [...new Set([...closure.members, ...closure.joined.members])],
});

/**
 * The sources and members a query reads, what its `ref`s read on the sources they join
 * included; a query that does not resolve reads none known.
 */
export function readsOf(options: DashOptions, query: WireQuery): Reads {
	return everyRead(queryClosure(options.model, query));
}

/**
 * What the host is asked of whoever reads a query as a free question: `view` on each source
 * and member it reads, and, where the host asks on every read (the host's `everyRead`), on
 * what its `ref`s read through their joins. Without that option a `ref` is asked about by its
 * own id alone.
 */
export function askedOf(options: DashOptions, query: WireQuery): Reads {
	const closure = queryClosure(options.model, query);
	return asksOnEveryRead(options.access)
		? everyRead(closure)
		: { sources: closure.sources, members: closure.members };
}

/** Fields of one source, as a query that reads only what listing them reads. */
export const fieldsRead = (source: string, fields: readonly string[]): WireQuery => ({
	kind: "aggregate",
	source,
	measures: [],
	dimensions: fields.map((member, at) => ({ id: `d${at + 1}` as const, member })),
});

/**
 * One field, as a query that reads only what reading it reads: itself, by the id its own
 * source declares it under, and the name it is shown as. A field's id starts with the source
 * it is read from (`task.owner.name` is read from `task`).
 */
export const fieldRead = (field: string): WireQuery =>
	fieldsRead(parseMemberId(field)?.source ?? "", [field]);

/**
 * What a filter a viewer writes (a `filters` pick) on `source` reads, as a free question asks:
 * each member and what it reads through a join, and every source but the one it narrows (whose
 * tiles the viewer reads under the dashboard already).
 */
function writtenReads(options: DashOptions, source: string, filter: WireFilter): Reads {
	const reads = readsOf(options, { kind: "aggregate", source, measures: [], filters: filter });
	return { sources: reads.sources.filter((s) => s !== source), members: reads.members };
}

/**
 * Refuses a filter a viewer writes that reads what they may not: the sensitive rule, and the
 * host's `view` on each member and other source, whatever the host's `everyRead` says, as a
 * free question is asked. A filter is a way to read a field (by which rows come back), so a
 * viewer refused a field is refused a filter on it. Only a signed-in viewer writes one.
 */
export async function admitWritten(
	options: DashOptions,
	principal: Principal,
	written: { source: string; filter: WireFilter; asked?: Asked | undefined },
): Promise<void> {
	const reads = writtenReads(options, written.source, written.filter);
	if (principal.channel !== "user")
		throw new HttpError(403, "FORBIDDEN", "A filter of your own needs a signed-in viewer.");
	refuseSensitive(options, principal.viewer, reads.members);
	await authorizeReads(options, principal.viewer, { ...reads, asked: written.asked });
}

/**
 * Whether a viewer may filter `source` on one of its fields themselves (`admitWritten` of a
 * filter on it): what a client is told it may answer a filter pick on, in the browser.
 */
export async function mayFilterOn(
	options: DashOptions,
	principal: Principal,
	field: { source: string; member: string; asked?: Asked | undefined },
): Promise<boolean> {
	if (principal.channel !== "user") return false;
	const filter = { member: field.member, op: "set" as const, values: [] };
	const reads = writtenReads(options, field.source, filter);
	if (refusedSensitive(options, principal.viewer, reads.members) !== undefined) return false;
	const refused = await refusedRead(options, principal.viewer, { ...reads, asked: field.asked });
	return refused === undefined;
}

/**
 * `admitReader` for a query: every source and member its closure reads, and what a `ref` in it
 * reads on the source it joins (that source, and the fields declared on its label column), as a
 * field named through the join is asked about.
 */
export async function admitQuery(
	options: DashOptions,
	principal: Principal,
	query: WireQuery,
	asked?: Asked,
): Promise<void> {
	if (!asksOnEveryRead(options.access)) return;
	await admitReader(options, principal, { ...everyRead(closureOf(options, query)), asked });
}

/**
 * The two rules every read passes, for whoever reads `query`, however it is answered (by the
 * engine, or from a list a dashboard wrote down): no member the sensitive rule keeps from them,
 * and, where the host asks on every read, `view` on each source and member. A query that names
 * what the model does not have is refused as invalid, never read.
 */
export async function admitRead(
	options: DashOptions,
	principal: Principal,
	query: WireQuery,
	asked?: Asked,
): Promise<void> {
	checkSensitive(options, principal, query);
	await admitQuery(options, principal, query, asked);
}
