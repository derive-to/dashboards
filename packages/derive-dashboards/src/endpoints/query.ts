import type { Principal } from "@derive-to/dashboards-core";
import {
	createDashEndpoint,
	queryClosure,
	recordDimensions,
	recordOrder,
	type WireQuery,
} from "@derive-to/dashboards-core";
import { EngineError } from "@derive-to/dashboards-core/engine";
import { type Asked, authorizeFree, checkSensitive, readableOffer } from "../authorize";
import { bodies, parseWith } from "../body";
import { checkRange, checkTime } from "../checks";
import { issueDrill } from "../drill-seal";
import { type Execution, execute, type Runtime, wire } from "../execute";
import type { ReadBatch } from "../read-batch";
import { executeRecords } from "../records-read";
import { calendarOf, nowOf, userOf } from "../request";
import { batchOf, concurrencyOf, lineError, streamLines } from "../tiles";

const RECORDS_LIMIT = 50;

/** Who asks a free query, in which request, and what the host has answered in it so far, if anything. */
type Asker = {
	principal: Principal | null;
	request: Request;
	asked?: Asked;
	/** One `now` for every query of one request, so their ranges agree. */
	now?: Date;
	batch?: ReadBatch;
};

/** A free query, authorized for this viewer as one: `view` on every source and member it reads. */
export async function freeExecution(rt: Runtime, by: Asker, query: WireQuery): Promise<Execution> {
	const { request } = by;
	const user = userOf(by.principal);
	const asked: Asked = by.asked ?? new Map();
	await authorizeFree(rt.options, user.viewer, query, asked);
	const calendar = calendarOf(rt.options, undefined, request);
	checkRange(query.time?.range, calendar.timezone);
	return {
		rt,
		request,
		principal: user,
		now: by.now ?? nowOf(rt.options),
		calendar,
		query,
		lock: [],
		coverage: { applied: [], dropped: [] },
		asked,
		...(by.batch === undefined ? {} : { batch: by.batch }),
	};
}

/** A free query's answer, with what a click on each of its rows drills into. */
async function runFree(
	rt: Runtime,
	principal: Principal | null,
	request: Request,
	query: WireQuery,
) {
	const x = await freeExecution(rt, { principal, request }, query);
	const answer = await execute(x);
	const drill = await issueDrill(
		{ rt, principal: x.principal, origin: { kind: "query", query } },
		answer,
		{ query, request, series: true, now: x.now, asked: x.asked },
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
			handler: ({ body, principal, request }) => {
				// One request: one now, one batch, and the host asked about each member once.
				const asked: Asked = new Map();
				const by = { principal, request, asked, now: nowOf(rt.options) };
				const batch = batchOf(rt, request);
				return streamLines(
					body.queries.map(
						(q) => async () => wire(await execute(await freeExecution(rt, { ...by, batch }, q))),
					),
					concurrencyOf(rt),
					lineError(rt.options, request, batch),
					batch,
				);
			},
		}),
		queryRecords: createDashEndpoint("/query/records", {
			method: "POST",
			access: { kind: "signed_in" },
			parse: (input) => parseWith(bodies.queryRecords, input, "QUERY_INVALID"),
			handler: async ({ body, principal, request }) => {
				// The rows show the source's record columns, so the viewer needs view on those too.
				// The order's dimensions too, the caller's or the source's own: a row's place must not
				// say what the viewer may not read.
				const { model } = rt.options;
				const order = body.order ?? recordOrder(model, body.query.source);
				const names = [
					...recordDimensions(model, body.query.source),
					...order.map(([name]) => name),
				];
				const columns = [...new Set(names)].map((n, i) => ({
					id: `d${i + 1}` as const,
					member: `${body.query.source}.${n}`,
				}));
				const read = { ...body.query, dimensions: columns };
				const user = userOf(principal);
				// One request: the host is asked about each source and member once, here and below.
				const asked: Asked = new Map();
				checkSensitive(rt.options, user, read);
				await authorizeFree(rt.options, user.viewer, read, asked);
				const x = await freeExecution(rt, { principal, request, asked }, body.query);
				const after = body.after === undefined ? {} : { after: body.after };
				const shape = body.order === undefined ? {} : { shape: { order: body.order } };
				return executeRecords(x, { limit: body.limit ?? RECORDS_LIMIT, ...after, ...shape });
			},
		}),
		queryValidate: createDashEndpoint("/query/validate", {
			method: "POST",
			access: { kind: "signed_in" },
			parse: (input) => parseWith(bodies.query, input, "QUERY_INVALID"),
			handler: async ({ body, principal, request }) => {
				const offer = await readableOffer(rt.options, userOf(principal).viewer, body.query);
				const { issues } = queryClosure(rt.options.model, body.query, offer);
				if (issues.length > 0 || !body.query.time) return { issues };
				try {
					checkTime(rt, body.query, calendarOf(rt.options, undefined, request).timezone);
				} catch (error) {
					if (!(error instanceof EngineError)) throw error;
					return {
						issues: [{ code: "QUERY_INVALID" as const, path: ["time"], message: error.message }],
					};
				}
				return { issues };
			},
		}),
	};
}
