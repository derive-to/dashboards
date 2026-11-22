import {
	createDashEndpoint,
	documentLock,
	parseMemberId,
	resolveDimension,
	type ValuesResponse,
} from "@derive-to/dashboards-core";
import { bodies, parseWith } from "../body";
import type { Runtime } from "../execute";
import { HttpError } from "../http";
import { executeRecords } from "../records-read";
import { nowOf, userOf } from "../request";
import { docFor, type TileCtx } from "../tile-doc";
import { type Ctx, runTile, streamTiles, tileExecution } from "../tiles";
import { viewDashboard } from "./access";
import { memberValues } from "./values";

/** Which document the request names, as a drill names it. */
function documentOf(a: TileCtx): Pick<Ctx, "document"> {
	if (a.merged === true) return { document: "merged" };
	if (a.draft === true) return { document: { draft: true } };
	return a.at === undefined ? {} : { document: { version: a.at } };
}

/** What every tile of one request shares: the dashboard pinned at its version (or the viewer's draft), the picks, one `now`. */
export async function tileContext(rt: Runtime, a: TileCtx): Promise<Ctx> {
	const principal = userOf(a.principal);
	const loaded = await docFor(rt, a, principal);
	return {
		rt,
		request: a.request,
		principal,
		dashboardId: loaded.id,
		doc: loaded.document,
		picks: a.picks ?? {},
		now: nowOf(rt.options),
		...documentOf(a),
		...("version" in loaded ? { version: loaded.version } : {}),
	};
}

const RECORDS_LIMIT = 50;

/** A dashboard filter control's values: its own list, or the values of its member the viewer can see under the lock. */
function controlValues(
	rt: Runtime,
	ctx: Ctx,
	a: { controlId: string; search?: string; keys?: readonly string[]; limit?: number },
): Promise<ValuesResponse> {
	const control = ctx.doc.controls.find((c) => c.id === a.controlId);
	if (control?.kind !== "filter")
		throw new HttpError(404, "NOT_FOUND", `There is no filter control "${a.controlId}".`);
	const own = control.values;
	if (typeof own === "object") return Promise.resolve({ values: [...own], more: false });
	const x = {
		rt,
		request: ctx.request,
		principal: ctx.principal,
		now: ctx.now,
		lock: documentLock(ctx.doc),
		coverage: { applied: [], dropped: [] },
		dashboardId: ctx.dashboardId,
	};
	return memberValues(x, { ...a, member: control.member }).then((page) =>
		inDeclaredOrder(rt, control.member, page),
	);
}

/** A page of values in the order the model declares them, when it declares a list. */
function inDeclaredOrder(rt: Runtime, member: string, page: ValuesResponse): ValuesResponse {
	const source = parseMemberId(member)?.source;
	const def = source === undefined ? undefined : resolveDimension(rt.options.model, source, member);
	const declared =
		def?.dimension.kind === "string" && Array.isArray(def.dimension.values)
			? def.dimension.values
			: undefined;
	if (declared === undefined) return page;
	const rank = (v: unknown) => {
		const i = declared.findIndex((d) => d === v);
		return i === -1 ? declared.length : i;
	};
	return { ...page, values: page.values.toSorted((x, y) => rank(x) - rank(y)) };
}

/** Running a dashboard's tiles, records and control values by reference. */
function runEndpoints(rt: Runtime) {
	return {
		tile: createDashEndpoint("/dashboards/tile", {
			method: "POST",
			access: viewDashboard,
			parse: (input) => parseWith(bodies.tile, input),
			handler: async ({ body, principal, request }) =>
				runTile(await tileContext(rt, { ...body, principal, request }), body),
		}),
		tiles: createDashEndpoint("/dashboards/tiles", {
			method: "POST",
			access: viewDashboard,
			respond: "ndjson",
			parse: (input) => parseWith(bodies.tiles, input),
			handler: async ({ body, principal, request }) =>
				streamTiles(await tileContext(rt, { ...body, principal, request }), body.tiles),
		}),
		records: createDashEndpoint("/dashboards/records", {
			method: "POST",
			access: viewDashboard,
			parse: (input) => parseWith(bodies.records, input),
			handler: async ({ body, principal, request }) => {
				const x = tileExecution(await tileContext(rt, { ...body, principal, request }), body);
				const after = body.after === undefined ? {} : { after: body.after };
				return executeRecords(x, { limit: body.limit ?? RECORDS_LIMIT, ...after });
			},
		}),
		controlValues: createDashEndpoint("/dashboards/control-values", {
			method: "POST",
			access: viewDashboard,
			parse: (input) => parseWith(bodies.controlValues, input),
			handler: async ({ body, principal, request }) =>
				controlValues(rt, await tileContext(rt, { ...body, principal, request }), body),
		}),
	};
}

/** Dashboards by reference: listed, read, and their tiles, records and control values run. */
export function dashboardEndpoints(rt: Runtime) {
	return runEndpoints(rt);
}
