import {
	type CodeDashboard,
	createDashEndpoint,
	type DashOptions,
	type Doc,
	type EndpointAccess,
	NEGATIVE_OPS,
	NULL_OPS,
	type Picks,
	POSITIVE_OPS,
	type Principal,
	type Resource,
} from "@derive-dashboards/core";
import { z } from "zod";
import { HttpError } from "./http";
import { metaFor } from "./meta";
import { type Ctx, runTile, streamTiles } from "./tiles";

const DEFAULT = "default:";

/** A code-defined dashboard by id (`default:<key>`), at version 0. */
function codeDashboard(
	options: DashOptions,
	id: string,
): { id: string; version: 0; document: Doc } {
	const key = id.startsWith(DEFAULT) ? id.slice(DEFAULT.length) : undefined;
	const found = (options.dashboards ?? []).find((d: CodeDashboard) => d.key === key);
	if (found === undefined) throw new HttpError(404, "NOT_FOUND", `There is no dashboard "${id}".`);
	return { id, version: 0, document: found.document };
}

const primitive = z.union([z.string(), z.number(), z.boolean(), z.null()]);
const grain = z.enum(["hour", "day", "week", "month", "quarter", "year"]);
const pick = z.union([
	z.strictObject({
		op: z.enum([...POSITIVE_OPS, ...NEGATIVE_OPS, ...NULL_OPS]),
		values: z.array(primitive).max(100),
	}),
	z.strictObject({ last: z.int().min(1).max(10_000), unit: grain, includeCurrent: z.boolean() }),
	z.strictObject({ from: z.string().max(40), to: z.string().max(40) }),
	primitive,
]);

const tilesBody = z.strictObject({
	dashboardId: z.string().max(200),
	tiles: z
		.array(
			z.strictObject({ widgetId: z.string().max(200), query: z.string().max(100).exactOptional() }),
		)
		.min(1)
		.max(50),
	picks: z.record(z.string().max(200), pick).exactOptional(),
});

const tileBody = z.strictObject({
	dashboardId: z.string().max(200),
	widgetId: z.string().max(200),
	query: z.string().max(100).exactOptional(),
	picks: z.record(z.string().max(200), pick).exactOptional(),
});

const getBody = z.strictObject({ dashboardId: z.string().max(200) });

function parseWith<T>(schema: z.ZodType<T>, input: unknown): T {
	const parsed = schema.safeParse(input);
	if (!parsed.success) throw new HttpError(400, "QUERY_INVALID", z.prettifyError(parsed.error));
	return parsed.data;
}

const viewDashboard: EndpointAccess = {
	kind: "can",
	verb: "view",
	resource: (body: unknown): Resource => ({
		kind: "dashboard",
		id: parseWith(getBody.loose(), body).dashboardId,
	}),
};

/** What every tile of one request shares: the dashboard, the picks and one `now`. */
function tileContext(
	options: DashOptions,
	a: { dashboardId: string; picks?: Picks; principal: Principal | null; request: Request },
): Ctx {
	if (a.principal === null) throw new HttpError(401, "UNAUTHORIZED", "Sign in first.");
	const { document } = codeDashboard(options, a.dashboardId);
	const now = options.now?.() ?? new Date();
	return {
		options,
		request: a.request,
		principal: a.principal,
		dashboardId: a.dashboardId,
		doc: document,
		picks: a.picks ?? {},
		now,
	};
}

/** The endpoints every install has. Each declares who may call it. */
export function coreEndpoints(options: DashOptions) {
	return {
		meta: createDashEndpoint("/meta", {
			method: "GET",
			access: { kind: "signed_in" },
			parse: () => ({}),
			handler: () => metaFor(options),
		}),
		getDashboard: createDashEndpoint("/dashboards/get", {
			method: "POST",
			access: viewDashboard,
			parse: (input) => parseWith(getBody, input),
			handler: ({ body }) => codeDashboard(options, body.dashboardId),
		}),
		tile: createDashEndpoint("/dashboards/tile", {
			method: "POST",
			access: viewDashboard,
			parse: (input) => parseWith(tileBody, input),
			handler: ({ body, principal, request }) => {
				const ctx = tileContext(options, { ...body, principal, request });
				return runTile(ctx, body.query === undefined ? body : { ...body, query: body.query });
			},
		}),
		tiles: createDashEndpoint("/dashboards/tiles", {
			method: "POST",
			access: viewDashboard,
			respond: "ndjson",
			parse: (input) => parseWith(tilesBody, input),
			handler: ({ body, principal, request }) =>
				streamTiles(tileContext(options, { ...body, principal, request }), body.tiles),
		}),
	};
}
