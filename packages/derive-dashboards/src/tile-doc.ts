import type { Picks, Principal } from "@derive-dashboards/core";
import { versionDoc } from "./checks";
import { loadDashboard } from "./dashboards";
import { draftDoc, editorOf, rowId, storeFor } from "./editing";
import type { Runtime } from "./execute";
import { HttpError } from "./http";
import type { userOf } from "./request";

/** Which document a tile request runs against, and who may ask for each. */

export type TileCtx = {
	dashboardId: string;
	version?: number;
	picks?: Picks;
	draft?: true;
	merged?: true;
	at?: number;
	principal: Principal | null;
	request: Request;
};

/**
 * The document tiles run against: the viewer's open draft, what publishing it would make now,
 * an earlier version being previewed, or else the pinned current version. All but the last
 * need `edit`.
 */
export async function docFor(rt: Runtime, a: TileCtx, principal: ReturnType<typeof userOf>) {
	const sources = [a.draft, a.merged, a.at].filter((s) => s !== undefined).length;
	if (sources > 1)
		throw new HttpError(
			400,
			"BODY_INVALID",
			"A tile runs against one document: send at most one of draft, merged and at.",
		);
	if (a.draft === true || a.merged === true) {
		const draft = await draftDoc(rt, a.request, principal, a.dashboardId);
		if (a.draft === true) return { id: a.dashboardId, document: draft.doc };
		const merged = await storeFor(rt, a.request).preview({
			...editorOf(principal),
			id: await rowId(rt, a.request, principal, a.dashboardId),
		});
		return { id: a.dashboardId, document: merged.doc };
	}
	if (a.at !== undefined) {
		const old = await versionDoc(rt, a.request, principal, { ...a, version: a.at });
		return { id: a.dashboardId, document: old.doc };
	}
	const ref = { id: a.dashboardId, ...(a.version === undefined ? {} : { version: a.version }) };
	return loadDashboard(rt.options, a.request, principal, ref);
}
