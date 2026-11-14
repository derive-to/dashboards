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

/** The tile's composed query as drawn, as a digest: a draft or a version that changed it is stale. */
export const revisionOf = async (query: WireQuery): Promise<string> =>
	(await sha256(canonical(query))).slice(0, 32);

/** A path's steps as a digest: what a selection drawn under them is bound to. */
export const pathDigest = async (steps: readonly DrillStep[]): Promise<string> =>
	(await sha256(canonical(steps))).slice(0, 32);
