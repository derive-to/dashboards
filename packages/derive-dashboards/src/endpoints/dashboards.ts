import {
	createDashEndpoint,
	documentLock,
	type Picks,
	type Principal,
	type ValuesResponse,
} from "@derive-dashboards/core";
import { bodies, parseWith } from "../body";
import { listDashboards, loadDashboard } from "../dashboards";
import { draftDoc, hasOpenDraft, ownUnpublished, unpublishedFor } from "../editing";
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
	draft?: true;
	principal: Principal | null;
	request: Request;
};

/** The document tiles run against: the viewer's open draft when asked, else the pinned version. */
async function docFor(rt: Runtime, a: TileCtx, principal: ReturnType<typeof userOf>) {
	if (a.draft === true) {
		const draft = await draftDoc(rt, a.request, principal, a.dashboardId);
		return { id: a.dashboardId, document: draft.doc };
	}
	const ref = { id: a.dashboardId, ...(a.version === undefined ? {} : { version: a.version }) };
	return loadDashboard(rt.options, a.request, principal, ref);
}

/** What every tile of one request shares: the dashboard pinned at its version (or the viewer's draft), the picks, one `now`. */
async function tileContext(rt: Runtime, a: TileCtx): Promise<Ctx> {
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

/** A dashboard as its viewer sees it, or the caller's own unpublished one from their draft. */
async function loadOrDraft(
	rt: Runtime,
	request: Request,
	user: ReturnType<typeof userOf>,
	id: string,
) {
	try {
		return await loadDashboard(rt.options, request, user, { id });
	} catch (error) {
		if (!(error instanceof HttpError) || error.code !== "NOT_FOUND") throw error;
		const draft = await unpublishedFor(rt, request, user, id);
		if (draft === null) throw error;
		return { id, version: 0, document: draft.doc, unpublished: true as const };
	}
}

/** Listing and reading dashboards. */
function readEndpoints(rt: Runtime) {
	const { options } = rt;
	return {
		listDashboards: createDashEndpoint("/dashboards/list", {
			method: "GET",
			access: { kind: "signed_in" },
			parse: (input) => parseWith(bodies.list, input),
			handler: async ({ principal, request }) => {
				const user = userOf(principal);
				const { viewer } = user;
				const all = await listDashboards(options, request, user);
				const allowed = await Promise.all(
					all.map((d) =>
						Promise.resolve(options.access.can(viewer, "view", { kind: "dashboard", id: d.id })),
					),
				);
				const own = await ownUnpublished(rt, request, user);
				const create =
					options.database !== undefined &&
					(await options.access.can(viewer, "edit", { kind: "tenant" }));
				return {
					dashboards: [...all.filter((_d, i) => allowed[i] === true), ...own],
					can: { create },
				};
			},
		}),
		getDashboard: createDashEndpoint("/dashboards/get", {
			method: "POST",
			access: viewDashboard,
			parse: (input) => parseWith(bodies.dashboard, input),
			handler: async ({ body, principal, request }) => {
				const user = userOf(principal);
				const loaded = await loadOrDraft(rt, request, user, body.dashboardId);
				const resource = { kind: "dashboard" as const, id: body.dashboardId };
				const [edit, manage] = await Promise.all([
					options.access.can(user.viewer, "edit", resource),
					options.access.can(user.viewer, "manage", resource),
				]);
				const canEdit = edit && options.database !== undefined;
				const waiting = canEdit && (await hasOpenDraft(rt, request, user, body.dashboardId));
				return {
					...loaded,
					can: { edit: canEdit, manage },
					...(waiting ? { hasDraft: true as const } : {}),
				};
			},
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
				return executeRecords(x, { limit: body.limit ?? RECORDS_LIMIT, offset: body.offset ?? 0 });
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
	return { ...readEndpoints(rt), ...runEndpoints(rt) };
}
