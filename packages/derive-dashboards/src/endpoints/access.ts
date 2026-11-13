import type { EndpointAccess, Resource } from "@derive-to/dashboards-core";
import { HttpError } from "../http";

/**
 * The id a body names in a field, before its schema checks it. A body without one is refused
 * here as malformed, so the host's `can` is never asked about an empty id.
 */
function idIn(body: unknown, field: string): string {
	const value: unknown =
		typeof body === "object" && body !== null
			? Object.getOwnPropertyDescriptor(body, field)?.value
			: undefined;
	if (typeof value === "string" && value !== "") return value;
	throw new HttpError(400, "BODY_INVALID", `${field}: a non-empty id is required.`);
}

/** The dashboard a body names. */
const dashboardIn = (body: unknown): Resource => ({
	kind: "dashboard",
	id: idIn(body, "dashboardId"),
});

/** `view` on the dashboard the body names. The body is checked by the endpoint's own schema after. */
export const viewDashboard: EndpointAccess = { kind: "can", verb: "view", resource: dashboardIn };

/** `edit` on the dashboard the body names: drafts, and tiles run against one. */
export const editDashboard: EndpointAccess = { kind: "can", verb: "edit", resource: dashboardIn };

/** `edit` on the tenant: making a new dashboard. */
export const editTenant: EndpointAccess = {
	kind: "can",
	verb: "edit",
	resource: () => ({ kind: "tenant" }),
};

/** `view` on the member the body names. */
export const viewMember: EndpointAccess = {
	kind: "can",
	verb: "view",
	resource: (body: unknown): Resource => ({ kind: "member", id: idIn(body, "member") }),
};
