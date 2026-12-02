import {
	type DashOptions,
	membersShowing,
	type Offer,
	type Principal,
	queryClosure,
	type Resource,
	sensitiveIndex,
	sourceOf,
	type Viewer,
	type WireQuery,
} from "@derive-to/dashboards-core";
import { drillOwner } from "@derive-to/dashboards-core/internal";
import { allows, allowsSensitive, asksOnEveryRead } from "./grant";
import { HttpError } from "./http";

/**
 * What the host has answered so far in one request, by resource: each source and member is
 * asked of it once, however many queries of the request read it.
 */
export type Asked = Map<string, Promise<boolean>>;

/** Whether the host grants `view` on a source or a member, asked once per request (`asked`). */
export function mayView(
	options: DashOptions,
	viewer: Viewer,
	resource: Extract<Resource, { kind: "source" | "member" }>,
	asked?: Asked,
): Promise<boolean> {
	const key = `${resource.kind}:${resource.id}`;
	const known = asked?.get(key);
	if (known !== undefined) return known;
	const answer = allows(options.access, viewer, "view", resource);
	asked?.set(key, answer);
	return answer;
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
 * The first of `members` the sensitive rule keeps from this viewer: one that answers to a
 * member the model marks sensitive (itself, or one whose column it shows) which the host's
 * `sensitive` does not allow them. A principal with no viewer (a public link) reads none.
 */
function refusedSensitive(
	options: DashOptions,
	viewer: Viewer | undefined,
	members: readonly string[],
): string | undefined {
	const index = indexOf(options.model);
	return ownersOf(options, members).find((id) => {
		const owners = index.get(id) ?? [];
		if (owners.length === 0) return false;
		return (
			viewer === undefined ||
			!owners.every((owner) => allowsSensitive(options.access, viewer, owner))
		);
	});
}

/** The members a viewer may read under the sensitive rule: `members` without those it keeps from them. */
export function withoutSensitive(
	options: DashOptions,
	viewer: Viewer,
	members: readonly string[],
): string[] {
	return members.filter((id) => refusedSensitive(options, viewer, [id]) === undefined);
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

/** Refused unless the host grants this viewer `view` on each source and each member's owner. */
export async function authorizeReads(
	options: DashOptions,
	viewer: Viewer,
	reads: { sources: readonly string[]; members: readonly string[]; asked?: Asked | undefined },
): Promise<void> {
	const checks = [
		...reads.sources.map((id) => ({ kind: "source" as const, id })),
		...ownersOf(options, reads.members).map((id) => ({ kind: "member" as const, id })),
	];
	const answers = await Promise.all(checks.map((r) => mayView(options, viewer, r, reads.asked)));
	const refused = checks.find((_r, i) => answers[i] !== true);
	if (refused !== undefined)
		throw new HttpError(403, "FORBIDDEN", `You cannot read the ${refused.kind} "${refused.id}".`);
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
	reads: { sources: readonly string[]; members: readonly string[]; asked?: Asked | undefined },
): Promise<void> {
	if (!asksOnEveryRead(options.access)) return;
	if (principal.channel !== "user")
		throw new HttpError(403, "FORBIDDEN", "Reading here needs a signed-in viewer.");
	await authorizeReads(options, principal.viewer, reads);
}

/**
 * The members of the host's model that show a source's key columns. A page of a source's rows
 * is ordered by its key last, whatever else orders it, so a row's place follows the key's
 * values: whoever is kept from a member that shows them is kept from the rows.
 */
export function keyMembers(options: DashOptions, source: string): string[] {
	const key = sourceOf(options.model, source)?.key ?? [];
	return [...new Set(key.flatMap((column) => membersShowing(options.model, source, column)))];
}

/**
 * Whether either rule keeps this principal from any of `members`: the sensitive rule, or, where
 * the host asks on every read, its `can`. For a place that says so in its own words, not by a
 * refusal.
 */
export async function keptFrom(
	options: DashOptions,
	principal: Principal,
	members: readonly string[],
): Promise<boolean> {
	const viewer = principal.channel === "user" ? principal.viewer : undefined;
	if (refusedSensitive(options, viewer, members) !== undefined) return true;
	if (!asksOnEveryRead(options.access)) return false;
	if (viewer === undefined) return true;
	const answers = await Promise.all(
		ownersOf(options, members).map((id) => mayView(options, viewer, { kind: "member", id })),
	);
	return !answers.every(Boolean);
}

/** The sources and members a query reads; a query that does not resolve reads none known. */
export function readsOf(options: DashOptions, query: WireQuery) {
	const { sources, members } = queryClosure(options.model, query);
	return { sources, members };
}

/** `admitReader` for a query: every source and member its closure reads. */
export async function admitQuery(
	options: DashOptions,
	principal: Principal,
	query: WireQuery,
	asked?: Asked,
): Promise<void> {
	if (!asksOnEveryRead(options.access)) return;
	await admitReader(options, principal, { ...closureOf(options, query), asked });
}
