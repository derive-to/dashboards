import { createDashEndpoint, type EndpointAccess, type Resource } from "@derive-to/dashboards-core";
import { bodies, parseWith } from "../body";
import { runDrill } from "../drill";
import type { Runtime } from "../execute";
import { HttpError } from "../http";

/** The dashboard a drill body starts from, before its schema checks it. */
function dashboardOf(body: unknown): Resource {
	const { origin } = parseWith(bodies.drill, body).state;
	if (origin.kind !== "dashboard")
		throw new HttpError(400, "BODY_INVALID", "state.origin: a dashboard's tile is required here.");
	return { kind: "dashboard", id: origin.dashboardId };
}

/** Refused before anything else while the server has drill-in off. */
function drillOn(rt: Runtime): void {
	if (rt.options.drill === false)
		throw new HttpError(
			403,
			"DRILL_DENIED",
			"Drilling is off on this server (its drill option is false).",
		);
}

/** `view` on the dashboard a drill starts from, as for its tile. */
const viewOrigin: EndpointAccess = { kind: "can", verb: "view", resource: dashboardOf };

/**
 * The rows behind a mark: of a dashboard's tile by reference, or of a free query. A drill reads
 * what its tile or query reads, narrowed; a field it adds (a Breakdown's) needs `view` on that
 * field and, when it is a field of another source, on that source, as a free query does; its
 * items need `view` on the source's records.
 */
export function drillEndpoints(rt: Runtime) {
	return {
		drill: createDashEndpoint("/dashboards/drill", {
			method: "POST",
			access: viewOrigin,
			parse: (input) => {
				drillOn(rt);
				return parseWith(bodies.drill, input);
			},
			handler: ({ body, principal, request }) => runDrill(rt, principal, request, body),
		}),
		queryDrill: createDashEndpoint("/query/drill", {
			method: "POST",
			access: { kind: "signed_in" },
			parse: (input) => {
				drillOn(rt);
				const body = parseWith(bodies.drill, input);
				if (body.state.origin.kind !== "query")
					throw new HttpError(400, "BODY_INVALID", "state.origin: a free query is required here.");
				return body;
			},
			handler: ({ body, principal, request }) => runDrill(rt, principal, request, body),
		}),
	};
}
