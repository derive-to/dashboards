import type { Principal } from "@derive-to/dashboards-core";
import {
	createDashEndpoint,
	queryClosure,
	recordDimensions,
	type WireQuery,
} from "@derive-to/dashboards-core";
import { type Asked, authorizeFree, checkSensitive, readableOffer } from "../authorize";
import { bodies, parseWith } from "../body";
import { issueDrill } from "../drill-seal";
import { type Execution, execute, type Runtime, wire } from "../execute";
import { executeRecords } from "../records-read";
import { calendarOf, nowOf, userOf } from "../request";
import { concurrencyOf, lineError, streamLines } from "../tiles";

const RECORDS_LIMIT = 50;

/** A free query, authorized for this viewer as one: `view` on every source and member it reads. */
export async function freeExecution(
	rt: Runtime,
	principal: Principal | null,
	request: Request,
	query: WireQuery,
): Promise<Execution> {
	const user = userOf(principal);
	const asked: Asked = new Map();
	await authorizeFree(rt.options, user.viewer, query, asked);
	return {
		rt,
		request,
		principal: user,
		now: nowOf(rt.options),
		calendar: calendarOf(rt.options, undefined, request),
		query,
		lock: [],
		coverage: { applied: [], dropped: [] },
		asked,
	};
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
		{ rt, principal: x.principal, origin: { kind: "query", query } },
		answer,
		{ query, request, series: true, now: x.now },
	);
	return drill === undefined ? wire(answer) : { ...wire(answer), drill };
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
						(q) => async () => wire(await execute(await freeExecution(rt, principal, request, q))),
					),
					concurrencyOf(rt),
					lineError(rt.options, request),
				),
		}),
		queryRecords: createDashEndpoint("/query/records", {
			method: "POST",
			access: { kind: "signed_in" },
			parse: (input) => parseWith(bodies.queryRecords, input, "QUERY_INVALID"),
			handler: async ({ body, principal, request }) => {
				// The rows show the source's record columns, so the viewer needs view on those too.
				// The order's dimensions too: a row's place must not say what the viewer may not read.
				const names = [
					...recordDimensions(rt.options.model, body.query.source),
					...(body.order ?? []).map(([name]) => name),
				];
				const columns = [...new Set(names)].map((n, i) => ({
					id: `d${i + 1}` as const,
					member: `${body.query.source}.${n}`,
				}));
				const read = { ...body.query, dimensions: columns };
				const user = userOf(principal);
				checkSensitive(rt.options, user, read);
				await authorizeFree(rt.options, user.viewer, read);
				const x = await freeExecution(rt, principal, request, body.query);
				const after = body.after === undefined ? {} : { after: body.after };
				const shape = body.order === undefined ? {} : { shape: { order: body.order } };
				return executeRecords(x, { limit: body.limit ?? RECORDS_LIMIT, ...after, ...shape });
			},
		}),
		queryValidate: createDashEndpoint("/query/validate", {
			method: "POST",
			access: { kind: "signed_in" },
			parse: (input) => parseWith(bodies.query, input, "QUERY_INVALID"),
			handler: async ({ body, principal }) => {
				const offer = await readableOffer(rt.options, userOf(principal).viewer, body.query);
				return { issues: queryClosure(rt.options.model, body.query, offer).issues };
			},
		}),
	};
}
