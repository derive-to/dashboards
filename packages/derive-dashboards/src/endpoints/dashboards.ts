import {
	createDashEndpoint,
	documentLock,
	type Primitive,
	parseMemberId,
	resolveDimension,
	type ValuesResponse,
} from "@derive-to/dashboards-core";
import { admitRead } from "../authorize";
import { bodies, parseWith } from "../body";
import type { Execution, Runtime } from "../execute";
import { HttpError } from "../http";
import { executeRecords } from "../records-read";
import { nowOf, userOf } from "../request";
import { shownDoc } from "../shown-doc";
import { readSlices } from "../slices";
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
	const at = { request: a.request, viewer: principal.viewer, widgets: a.widgets };
	return {
		rt,
		request: a.request,
		principal,
		dashboardId: loaded.id,
		doc: await shownDoc(rt, at, loaded.document),
		picks: a.picks ?? {},
		now: nowOf(rt.options),
		asked: new Map(),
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
	const x = {
		rt,
		request: ctx.request,
		principal: ctx.principal,
		now: ctx.now,
		lock: documentLock(ctx.doc),
		coverage: { applied: [], dropped: [] },
		dashboardId: ctx.dashboardId,
		asked: ctx.asked,
	};
	const own = control.values;
	if (typeof own === "object") return ownValues(x, control.member, own);
	return memberValues(x, { ...a, member: control.member }).then((page) =>
		inDeclaredOrder(rt, control.member, page),
	);
}

/**
 * A filter's own list of values. They are its field's values, whoever wrote them down, so they
 * are read under the same two rules as a list read from the rows (`admitRead`): the sensitive
 * rule, and the reader's own access where the host asks on every read. A field the model no
 * longer has is refused as invalid, as a list read from the rows would be: nobody can be asked
 * about a field that is not there, so its list is served to nobody.
 */
async function ownValues(
	x: Omit<Execution, "query" | "calendar">,
	member: string,
	values: readonly Primitive[],
): Promise<ValuesResponse> {
	const source = parseMemberId(member)?.source ?? "";
	const listed = {
		kind: "aggregate" as const,
		source,
		measures: [],
		dimensions: [{ id: "d1" as const, member }],
	};
	await admitRead(x.rt.options, x.principal, listed, x.asked);
	return { values: [...values], more: false };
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
				runTile(
					await tileContext(rt, { ...body, principal, request, widgets: [body.widgetId] }),
					body,
				),
		}),
		tiles: createDashEndpoint("/dashboards/tiles", {
			method: "POST",
			access: viewDashboard,
			respond: "ndjson",
			parse: (input) => parseWith(bodies.tiles, input),
			handler: async ({ body, principal, request }) =>
				streamTiles(
					await tileContext(rt, {
						...body,
						principal,
						request,
						widgets: [...new Set(body.tiles.map((t) => t.widgetId))],
					}),
					body.tiles,
				),
		}),
		slices: createDashEndpoint("/dashboards/slices", {
			method: "POST",
			access: viewDashboard,
			parse: (input) => parseWith(bodies.slices, input),
			// The tab's tiles are the widgets this request runs: a host may serve a document of them.
			handler: async ({ body, principal, request }) => {
				const widgets = [...new Set(body.widgets)];
				return readSlices(await tileContext(rt, { ...body, principal, request, widgets }), widgets);
			},
		}),
		records: createDashEndpoint("/dashboards/records", {
			method: "POST",
			access: viewDashboard,
			parse: (input) => parseWith(bodies.records, input),
			handler: async ({ body, principal, request }) => {
				const ctx = await tileContext(rt, {
					...body,
					principal,
					request,
					widgets: [body.widgetId],
				});
				const x = tileExecution(ctx, body);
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
