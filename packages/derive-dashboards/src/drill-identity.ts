import {
	canonical,
	type DrillStep,
	type Principal,
	principalTenant,
	type WireQuery,
} from "@derive-to/dashboards-core";
import { sha256 } from "./cache";
import { mac } from "./cursor-seal";
import type { Runtime } from "./execute";

/**
 * The fingerprint of a viewer's access: an HMAC under the server's key of who they are and
 * what decides what they may see (tenant, id, roles, attributes, the person an agent acts for).
 * Two requests with the same fingerprint see the same rows; it reveals nothing about either.
 */
export async function fingerprint(rt: Runtime, principal: Principal): Promise<string> {
	return mac(await rt.macKey, canonical(accessOf(principal)));
}

/** What decides what a principal may see, in a stable shape. */
function accessOf(principal: Principal) {
	const base = { tenant: principalTenant(principal), channel: principal.channel };
	return principal.channel === "user" ? { ...base, ...viewerAccess(principal.viewer) } : base;
}

/** A signed-in viewer's part of their access: who they are, their roles and attributes. */
const viewerAccess = (viewer: Extract<Principal, { channel: "user" }>["viewer"]) => ({
	id: viewer.id,
	agent: viewer.agent?.for ?? null,
	roles: [...(viewer.roles ?? [])].toSorted(),
	attributes: viewer.attributes ?? {},
});

const digestOf = async (query: WireQuery): Promise<string> =>
	(await sha256(canonical(query))).slice(0, 32);

const unnamed = <Entry extends { label?: string }>({ label: _label, ...entry }: Entry) => entry;

/**
 * The tile's composed query as drawn, as a digest: a draft or a version that changed it is stale.
 * The names of its entries are left out. They change no answer, and a host may write them in each
 * reader's language: a link opens for a reader of another.
 */
export const revisionOf = (query: WireQuery): Promise<string> =>
	digestOf({
		...query,
		measures: query.measures.map(unnamed),
		...(query.dimensions && { dimensions: query.dimensions.map(unnamed) }),
		...(query.calc && { calc: query.calc.map(unnamed) }),
	});

/** Whether a drill was drawn from this query. A link sealed before 0.52.1 holds the names too. */
export const isRevisionOf = async (revision: string, query: WireQuery): Promise<boolean> =>
	revision === (await revisionOf(query)) || revision === (await digestOf(query));

/** A path's steps as a digest: what a selection drawn under them is bound to. */
export const pathDigest = async (steps: readonly DrillStep[]): Promise<string> =>
	(await sha256(canonical(steps))).slice(0, 32);
