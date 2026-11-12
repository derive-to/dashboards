import type { Principal } from "@derive-dashboards/core";
import { createDashEndpoint, queryClosure, type WireQuery } from "@derive-dashboards/core";
import { authorizeFree } from "../authorize";
import { bodies, parseWith } from "../body";
import { type Execution, execute, executeRecords, type Runtime } from "../execute";
import { calendarOf, nowOf, userOf } from "../request";
import { streamLines } from "../tiles";

const RECORDS_LIMIT = 50;

/** A free query, authorized for this viewer as one: `view` on every source and member it reads. */
async function freeExecution(
	rt: Runtime,
	principal: Principal | null,
	request: Request,
	query: WireQuery,
): Promise<Execution> {
	const user = userOf(principal);
	await authorizeFree(rt.options, user.viewer, query);
	return {
		rt,
		request,
		principal: user,
		now: nowOf(rt.options),
		calendar: calendarOf(rt.options),
		query,
		lock: [],
		coverage: { applied: [], dropped: [] },
	};
}

/** Free queries: Explore and saved queries. A different grant from viewing a dashboard. */
export function queryEndpoints(rt: Runtime) {
	return {
		queryRun: createDashEndpoint("/query/run", {
			method: "POST",
			access: { kind: "signed_in" },
			parse: (input) => parseWith(bodies.query, input),
			handler: async ({ body, principal, request }) =>
				execute(await freeExecution(rt, principal, request, body.query)),
		}),
		queryBatch: createDashEndpoint("/query/batch", {
			method: "POST",
			access: { kind: "signed_in" },
			respond: "ndjson",
			parse: (input) => parseWith(bodies.queryBatch, input),
			handler: ({ body, principal, request }) =>
				streamLines(
					body.queries.map(
						(q) => async () => execute(await freeExecution(rt, principal, request, q)),
					),
				),
		}),
		queryRecords: createDashEndpoint("/query/records", {
			method: "POST",
			access: { kind: "signed_in" },
			parse: (input) => parseWith(bodies.queryRecords, input),
			handler: async ({ body, principal, request }) =>
				executeRecords(await freeExecution(rt, principal, request, body.query), {
					limit: body.limit ?? RECORDS_LIMIT,
					offset: body.offset ?? 0,
				}),
		}),
		queryValidate: createDashEndpoint("/query/validate", {
			method: "POST",
			access: { kind: "signed_in" },
			parse: (input) => parseWith(bodies.query, input),
			handler: ({ body }) => ({ issues: queryClosure(rt.options.model, body.query).issues }),
		}),
	};
}
