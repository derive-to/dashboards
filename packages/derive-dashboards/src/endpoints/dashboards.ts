import {
	createDashEndpoint,
	documentLock,
	type Picks,
	type Principal,
	type ValuesResponse,
} from "@derive-dashboards/core";
import { bodies, parseWith } from "../body";
import { listDashboards, loadDashboard } from "../dashboards";
import { executeRecords, type Runtime } from "../execute";
import { HttpError } from "../http";
import { nowOf, userOf } from "../request";
import { type Ctx, runTile, streamTiles, tileExecution } from "../tiles";
import { viewDashboard } from "./access";
import { memberValues } from "./values";

type TileCtx = {
	dashboardId: string;
	version?: number;
	picks?: Picks;
	principal: Principal | null;
	request: Request;
};

/** What every tile of one request shares: the dashboard pinned at its version, the picks, one `now`. */
function tileContext(rt: Runtime, a: TileCtx): Ctx {
	const principal = userOf(a.principal);
	const { document } = loadDashboard(rt.options, a.dashboardId, a.version);
	return {
		rt,
		request: a.request,
		principal,
		dashboardId: a.dashboardId,
		doc: document,
		picks: a.picks ?? {},
		now: nowOf(rt.options),
	};
}

const RECORDS_LIMIT = 50;

/** A dashboard filter control's values: its own list, or the values of its member the viewer can see under the lock. */
function controlValues(
	rt: Runtime,
	ctx: Ctx,
	a: { controlId: string; search?: string; limit?: number },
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
	return memberValues(x, { ...a, member: control.member });
}

/** Listing and reading dashboards. */
function readEndpoints(rt: Runtime) {
	const { options } = rt;
	return {
		listDashboards: createDashEndpoint("/dashboards/list", {
			method: "GET",
			access: { kind: "signed_in" },
			parse: (input) => parseWith(bodies.list, input),
			handler: async ({ principal }) => {
				const { viewer } = userOf(principal);
				const all = listDashboards(options);
				const allowed = await Promise.all(
					all.map((d) =>
						Promise.resolve(options.access.can(viewer, "view", { kind: "dashboard", id: d.id })),
					),
				);
				return { dashboards: all.filter((_d, i) => allowed[i] === true) };
			},
		}),
		getDashboard: createDashEndpoint("/dashboards/get", {
			method: "POST",
			access: viewDashboard,
			parse: (input) => parseWith(bodies.dashboard, input),
			handler: ({ body }) => loadDashboard(options, body.dashboardId),
		}),
	};
}

/** Running a dashboard's tiles, records and control values by reference. */
function runEndpoints(rt: Runtime) {
	return {
		tile: createDashEndpoint("/dashboards/tile", {
			method: "POST",
			access: viewDashboard,
			parse: (input) => parseWith(bodies.tile, input),
			handler: ({ body, principal, request }) =>
				runTile(tileContext(rt, { ...body, principal, request }), body),
		}),
		tiles: createDashEndpoint("/dashboards/tiles", {
			method: "POST",
			access: viewDashboard,
			respond: "ndjson",
			parse: (input) => parseWith(bodies.tiles, input),
			handler: ({ body, principal, request }) =>
				streamTiles(tileContext(rt, { ...body, principal, request }), body.tiles),
		}),
		records: createDashEndpoint("/dashboards/records", {
			method: "POST",
			access: viewDashboard,
			parse: (input) => parseWith(bodies.records, input),
			handler: ({ body, principal, request }) => {
				const x = tileExecution(tileContext(rt, { ...body, principal, request }), body);
				return executeRecords(x, { limit: body.limit ?? RECORDS_LIMIT, offset: body.offset ?? 0 });
			},
		}),
		controlValues: createDashEndpoint("/dashboards/control-values", {
			method: "POST",
			access: viewDashboard,
			parse: (input) => parseWith(bodies.controlValues, input),
			handler: ({ body, principal, request }) =>
				controlValues(rt, tileContext(rt, { ...body, principal, request }), body),
		}),
	};
}

/** Dashboards by reference: listed, read, and their tiles, records and control values run. */
export function dashboardEndpoints(rt: Runtime) {
	return { ...readEndpoints(rt), ...runEndpoints(rt) };
}
