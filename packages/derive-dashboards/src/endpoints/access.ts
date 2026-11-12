import type { EndpointAccess, Resource } from "@derive-dashboards/core";

/** `view` on the dashboard the body names. The body is checked by the endpoint's own schema after. */
export const viewDashboard: EndpointAccess = {
	kind: "can",
	verb: "view",
	resource: (body: unknown): Resource => ({
		kind: "dashboard",
		id:
			typeof body === "object" &&
			body !== null &&
			"dashboardId" in body &&
			typeof body.dashboardId === "string"
				? body.dashboardId
				: "",
	}),
};

/** `view` on the member the body names. */
export const viewMember: EndpointAccess = {
	kind: "can",
	verb: "view",
	resource: (body: unknown): Resource => ({
		kind: "member",
		id:
			typeof body === "object" &&
			body !== null &&
			"member" in body &&
			typeof body.member === "string"
				? body.member
				: "",
	}),
};
