import type { Picks, Principal } from "@derive-to/dashboards-core";
import { checkDraftLock, versionDoc } from "./checks";
import { loadDashboard } from "./dashboards";
import { draftDoc, servedDoc } from "./editing";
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
	/** The widgets the request runs: a host may serve only these (`HostedDashboards.get`). */
	widgets?: readonly string[];
};

/**
 * The document tiles run against: the viewer's open draft, what publishing it would make now,
 * an earlier version being previewed, or else the pinned current version. All but the last
 * need `edit`. A draft's own lock is its author's filter, not a published dashboard's: what it
 * changes is checked for them on every read (`checkDraftLock`), so a lock set before its author
 * lost access to what it reads does not go on testing rows for them.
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
		const as = a.draft === true ? "draft" : "merged";
		const document = await draftDoc(rt, a.request, principal, { id: a.dashboardId, as });
		const from = await servedDoc(rt, a.request, principal, a.dashboardId);
		await checkDraftLock(rt, principal.viewer, { from, to: document });
		return { id: a.dashboardId, document };
	}
	if (a.at !== undefined) {
		const old = await versionDoc(rt, a.request, principal, { ...a, version: a.at });
		return { id: a.dashboardId, document: old.doc };
	}
	const ref = {
		id: a.dashboardId,
		...(a.version === undefined ? {} : { version: a.version }),
		...(a.widgets === undefined ? {} : { widgets: a.widgets }),
	};
	return loadDashboard(rt, a.request, principal, ref);
}
