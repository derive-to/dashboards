import { createDashEndpoint } from "@derive-to/dashboards-core";
import { bodies, parseWith } from "../body";
import { runDrill } from "../drill";
import type { Runtime } from "../execute";
import { tileExecution } from "../tiles";
import { viewDashboard } from "./access";
import { tileContext } from "./dashboards";
import { freeExecution } from "./query";

/**
 * The rows behind a mark: of a dashboard's tile by reference, or of a free query. A drill reads
 * what its tile or query reads, narrowed; a field it adds (a step's, a Breakdown's, a free
 * query's item columns) needs `view` on that field, as a free query's fields do.
 */
export function drillEndpoints(rt: Runtime) {
	return {
		drill: createDashEndpoint("/dashboards/drill", {
			method: "POST",
			access: viewDashboard,
			parse: (input) => parseWith(bodies.drill, input),
			handler: async ({ body, principal, request }) => {
				const x = tileExecution(await tileContext(rt, { ...body, principal, request }), body);
				return runDrill(x, body.drill, body.view);
			},
		}),
		queryDrill: createDashEndpoint("/query/drill", {
			method: "POST",
			access: { kind: "signed_in" },
			parse: (input) => parseWith(bodies.queryDrill, input, "QUERY_INVALID"),
			handler: async ({ body, principal, request }) =>
				runDrill(await freeExecution(rt, principal, request, body.query), body.drill, body.view),
		}),
	};
}
