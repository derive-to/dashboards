import {
	type DashOptions,
	type Principal,
	principalTenant,
	type Resource,
	type Row,
	type Verb,
	type Viewer,
} from "@derive-to/dashboards-core";
import { parseDashboardId } from "./dashboard-id";
import { adapterFor } from "./dashboards";
import { allows } from "./grant";
import { requestDashboardRow } from "./request-rows";

/** Who made a stored dashboard, as `can` receives it. */
const ownerOf = (row: Row): { id: string; kind: "user" | "agent" } => ({
	id: String(row.owner_id),
	kind: row.owner_kind === "agent" ? "agent" : "user",
});

/**
 * A dashboard as `can` sees it: its id, and who made it when it is stored, so a host's rule
 * such as "people edit what they made" needs no table of its own. A built-in has no owner,
 * customized or not.
 */
export async function dashboardResource(
	options: DashOptions,
	request: Request,
	principal: Principal,
	id: string,
): Promise<Resource> {
	const adapter = adapterFor(options, request);
	if (adapter === undefined || id === "") return { kind: "dashboard", id };
	const tenant = principalTenant(principal);
	const row = await requestDashboardRow(request, adapter, tenant, parseDashboardId(id));
	// A built-in's stored copy belongs to nobody: it was made by whoever first pressed Edit.
	if (row === null || row.default_of !== null) return { kind: "dashboard", id };
	return { kind: "dashboard", id, owner: ownerOf(row) };
}

/** Whether the host grants this viewer the verb on a dashboard, as `can` sees it (`allows`). */
export async function allowsOnDashboard(
	options: DashOptions,
	request: Request,
	user: Principal & { viewer: Viewer },
	ask: { id: string; verb: Verb },
): Promise<boolean> {
	const resource = await dashboardResource(options, request, user, ask.id);
	return allows(options.access, user.viewer, ask.verb, resource);
}
