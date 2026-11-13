import {
	type DashOptions,
	type Principal,
	principalTenant,
	type Resource,
	type Row,
} from "@derive-dashboards/core";
import { adapterFor } from "./dashboards";
import { dashboardRow } from "./store/rows";

const DEFAULT = "default:";

/** Who made a stored dashboard, as `can` receives it. */
const ownerOf = (row: Row): { id: string; kind: "user" | "agent" } => ({
	id: String(row["owner_id"]),
	kind: row["owner_kind"] === "agent" ? "agent" : "user",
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
	const by = id.startsWith(DEFAULT) ? { key: id.slice(DEFAULT.length) } : { id };
	const row = await dashboardRow(adapter, tenant, by);
	// A built-in's stored copy belongs to nobody: it was made by whoever first pressed Edit.
	if (row === null || row["default_of"] !== null) return { kind: "dashboard", id };
	return { kind: "dashboard", id, owner: ownerOf(row) };
}
