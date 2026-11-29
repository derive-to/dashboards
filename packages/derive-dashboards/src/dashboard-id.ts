import type { Draft, DraftResponse, Row } from "@derive-to/dashboards-core";
import { HttpError } from "./http";

/**
 * What a client's dashboard id means: the one owner of that rule. A built-in is named by
 * `default:<key>`, and so is its tenant's stored copy once someone customized it; any other
 * id is a stored dashboard's own id. A dashboard answers to exactly one id, so the host's
 * `can`, which is asked about the id a client sent, is always asked about the dashboard it gets.
 */

const BUILT_IN = "default:";

export type DashboardRef = { key: string } | { id: string };

/** A client's id as a reference to a built-in (by key) or a stored dashboard (by id). */
export function parseDashboardId(id: string): DashboardRef {
	return id.startsWith(BUILT_IN) ? { key: id.slice(BUILT_IN.length) } : { id };
}

/** The id clients use for a built-in, customized or not. */
export const builtInId = (key: string) => `${BUILT_IN}${key}`;

/**
 * Refuses a stored row reached by an id it does not answer to: a built-in's copy by its
 * internal id. It is not found, as for any id that names nothing.
 */
export function expectServedAs(row: Row | null, ref: DashboardRef, id: string): void {
	if (row === null || "key" in ref) return;
	if (row.default_of !== null && row.default_of !== undefined)
		throw new HttpError(404, "NOT_FOUND", `There is no dashboard "${id}".`);
}

/** An answer that names a dashboard, naming it by the id the client used. */
export function servedAs<T extends { dashboardId: string }>(answer: T, id: string): T {
	return { ...answer, dashboardId: id };
}

/** A draft names the public dashboard ID and advertises support for guarded draft writes. */
export function servedDraft(draft: Draft, id = draft.dashboardId): DraftResponse {
	return { ...servedAs(draft, id), guardedDraftWrites: true };
}
