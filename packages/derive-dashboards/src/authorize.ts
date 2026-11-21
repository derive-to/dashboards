import {
	type DashOptions,
	type Offer,
	type Principal,
	parseMemberId,
	queryClosure,
	type Viewer,
	type WireQuery,
} from "@derive-to/dashboards-core";
import { allows, allowsSensitive } from "./grant";
import { HttpError } from "./http";

/** Whether the model marks a closure member (`source.name`) sensitive. */
function isSensitive(options: DashOptions, id: string): boolean {
	const ref = parseMemberId(id);
	if (ref === undefined) return false;
	const source = options.model.sources[ref.source];
	return (source?.dimensions[ref.name] ?? source?.measures[ref.name])?.sensitive === true;
}

/** A member the model marks sensitive is refused unless the host's `sensitive` says yes. */
function sensitiveAllowed(options: DashOptions, viewer: Viewer | undefined, id: string): boolean {
	if (!isSensitive(options, id)) return true;
	return viewer !== undefined && allowsSensitive(options.access, viewer, id);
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
 * Every form of query, by reference or free: no sensitive member unless the host allows it for
 * this viewer. A principal with no viewer (a public link) never reads one.
 */
export function checkSensitive(options: DashOptions, principal: Principal, query: WireQuery): void {
	const viewer = principal.channel === "user" ? principal.viewer : undefined;
	const refused = closureOf(options, query).members.find(
		(id) => !sensitiveAllowed(options, viewer, id),
	);
	if (refused !== undefined) throw new HttpError(403, "FORBIDDEN", `"${refused}" is sensitive.`);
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

/**
 * A free query (the widget builder's preview, an agent's question) is a different grant from viewing a dashboard: the
 * viewer needs `view` on every source and every member it reads.
 */
export async function authorizeFree(
	options: DashOptions,
	viewer: Viewer,
	query: WireQuery,
): Promise<void> {
	const closure = closureOf(options, query, await readableOffer(options, viewer, query));
	const checks = [
		...closure.sources.map((id) => ({ kind: "source" as const, id })),
		...closure.members.map((id) => ({ kind: "member" as const, id })),
	];
	const answers = await Promise.all(checks.map((r) => allows(options.access, viewer, "view", r)));
	const refused = checks.find((_r, i) => answers[i] !== true);
	if (refused !== undefined)
		throw new HttpError(403, "FORBIDDEN", `You cannot read the ${refused.kind} "${refused.id}".`);
}
