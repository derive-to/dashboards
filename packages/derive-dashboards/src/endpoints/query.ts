import type { Principal } from "@derive-to/dashboards-core";
import {
	createDashEndpoint,
	queryClosure,
	recordDimensions,
	type WireQuery,
} from "@derive-to/dashboards-core";
import { clientIds, positional } from "@derive-to/dashboards-core/schema";
import { authorizeFree } from "../authorize";
import { bodies, parseWith } from "../body";
import { issueDrill } from "../drill-seal";
import { type Execution, execute, type Runtime, wire } from "../execute";
import { executeRecords } from "../records-read";
import { calendarOf, nowOf, userOf } from "../request";
import { concurrencyOf, streamLines } from "../tiles";

const RECORDS_LIMIT = 50;

/** A free query, authorized for this viewer as one: `view` on every source and member it reads. */
export async function freeExecution(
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
		// The engine reads entries by position (d2 is the second dimension), whatever ids the client gave.
		query: positional(query),
		lock: [],
		coverage: { applied: [], dropped: [] },
	};
}

/** An answer's columns under the ids the client gave its entries (m0, revenue...), not the engine's positions. */
function inClientIds<A extends { columns: readonly { id: string }[] }>(
	answer: A,
	query: WireQuery,
): A {
	const ids = clientIds(query);
	return { ...answer, columns: answer.columns.map((c) => ({ ...c, id: ids.get(c.id) ?? c.id })) };
}

/** A free query's answer, with what a click on each of its rows drills into. */
async function runFree(
	rt: Runtime,
	principal: Principal | null,
	request: Request,
	query: WireQuery,
) {
	const x = await freeExecution(rt, principal, request, query);
	const answer = await execute(x);
	const drill = await issueDrill(
		{ rt, principal: x.principal, origin: { kind: "query", query: x.query } },
		answer,
		{ query: x.query, now: x.now },
	);
	const shown = inClientIds(wire(answer), query);
	return drill === undefined ? shown : { ...shown, drill };
}

/** Free queries: the widget builder's preview, an agent's question. A different grant from viewing a dashboard. */
export function queryEndpoints(rt: Runtime) {
	return {
		queryRun: createDashEndpoint("/query/run", {
			method: "POST",
			access: { kind: "signed_in" },
			parse: (input) => parseWith(bodies.query, input, "QUERY_INVALID"),
			handler: ({ body, principal, request }) => runFree(rt, principal, request, body.query),
		}),
		queryBatch: createDashEndpoint("/query/batch", {
			method: "POST",
			access: { kind: "signed_in" },
			respond: "ndjson",
			parse: (input) => parseWith(bodies.queryBatch, input, "QUERY_INVALID"),
			handler: ({ body, principal, request }) =>
				streamLines(
					body.queries.map(
						(q) => async () =>
							inClientIds(wire(await execute(await freeExecution(rt, principal, request, q))), q),
					),
					concurrencyOf(rt),
				),
		}),
		queryRecords: createDashEndpoint("/query/records", {
			method: "POST",
			access: { kind: "signed_in" },
			parse: (input) => parseWith(bodies.queryRecords, input, "QUERY_INVALID"),
			handler: async ({ body, principal, request }) => {
				// The rows show the source's record columns, so the viewer needs view on those too.
				const columns = recordDimensions(rt.options.model, body.query.source).map((n, i) => ({
					id: `d${i + 1}` as const,
					member: `${body.query.source}.${n}`,
				}));
				await authorizeFree(rt.options, userOf(principal).viewer, {
					...body.query,
					dimensions: columns,
				});
				const x = await freeExecution(rt, principal, request, body.query);
				const after = body.after === undefined ? {} : { after: body.after };
				return executeRecords(x, { limit: body.limit ?? RECORDS_LIMIT, ...after });
			},
		}),
		queryValidate: createDashEndpoint("/query/validate", {
			method: "POST",
			access: { kind: "signed_in" },
			parse: (input) => parseWith(bodies.query, input, "QUERY_INVALID"),
			handler: ({ body }) => ({ issues: queryClosure(rt.options.model, body.query).issues }),
		}),
	};
}
