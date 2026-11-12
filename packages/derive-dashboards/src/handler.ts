import {
	BASE_ERROR_CODES,
	type DashEndpoint,
	type DashOptions,
	type Principal,
} from "@derive-dashboards/core";
import { EngineError } from "@derive-dashboards/core/engine";
import { addRoute, createRouter, findRoute } from "rou3";
import { coreEndpoints } from "./endpoints";
import { errorResponse, HttpError, json, ndjson } from "./http";

/** Engine refusals the caller can fix are 400s; a plan that fails its own check is a 500. */
function engineStatus(error: EngineError): number {
	if (error.code === "PLAN_ASSERTION" || error.code === "NUMERIC_STORAGE") return 500;
	return error.code === "TENANT_MISSING" ? 403 : 400;
}

async function principalOf(options: DashOptions, request: Request): Promise<Principal | null> {
	const viewer = await options.viewer(request);
	return viewer === null ? null : { channel: "user", viewer };
}

async function authorize(
	options: DashOptions,
	endpoint: DashEndpoint,
	ctx: { body: unknown; principal: Principal | null },
) {
	const { access } = endpoint;
	if (access.kind === "public") return;
	if (ctx.principal?.channel !== "user") throw new HttpError(401, "UNAUTHORIZED", "Sign in first.");
	if (access.kind === "signed_in") return;
	const allowed = await options.access.can(
		ctx.principal.viewer,
		access.verb,
		access.resource(ctx.body),
	);
	if (!allowed) throw new HttpError(403, "FORBIDDEN", BASE_ERROR_CODES.FORBIDDEN.message);
}

async function readBody(request: Request): Promise<unknown> {
	if (request.method === "GET") return Object.fromEntries(new URL(request.url).searchParams);
	try {
		return await request.json();
	} catch {
		throw new HttpError(400, "QUERY_INVALID", "The body is not JSON.");
	}
}

async function dispatch(
	options: DashOptions,
	endpoint: DashEndpoint,
	request: Request,
): Promise<Response> {
	const principal = await principalOf(options, request);
	const body = endpoint.parse(await readBody(request));
	await authorize(options, endpoint, { body, principal });
	const output = await endpoint.handler({ body, principal, request });
	return endpoint.respond === "ndjson" ? ndjson(output) : json(200, output);
}

/**
 * The fetch handler: mount it at `basePath` (default `/api/dashboards`) in any framework
 * that speaks Request and Response.
 */
export function createHandler(options: DashOptions): (request: Request) => Promise<Response> {
	const base = options.basePath ?? "/api/dashboards";
	const router = createRouter<DashEndpoint>();
	const endpoints: DashEndpoint[] = Object.values(coreEndpoints(options));
	for (const endpoint of endpoints)
		addRoute(router, endpoint.method, `${base}${endpoint.path}`, endpoint);
	return async (request) => {
		const match = findRoute(router, request.method, new URL(request.url).pathname);
		if (match === undefined)
			return errorResponse(new HttpError(404, "NOT_FOUND", "There is no such endpoint."));
		try {
			return await dispatch(options, match.data, request);
		} catch (error) {
			if (error instanceof HttpError) return errorResponse(error);
			if (error instanceof EngineError)
				return json(engineStatus(error), { error: { code: error.code, message: error.message } });
			throw error;
		}
	};
}
