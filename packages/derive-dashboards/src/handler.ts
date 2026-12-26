import {
	type AskEndpoint,
	BASE_ERROR_CODES,
	CONTEXT_HEADER,
	CONTRACT_VERSION,
	type ContextOrigin,
	canonical,
	type DashEndpoint,
	type DashHook,
	type DashOptions,
	type EndpointContext,
	type HeadersLike,
	type HookContext,
	type Principal,
	type Viewer,
} from "@derive-to/dashboards-core";
import { addRoute, createRouter, findRoute } from "rou3";
import { coreEndpoints } from "./endpoints/index";
import type { Runtime } from "./execute";
import { allows } from "./grant";
import { errorResponse, HttpError, json, ndjson } from "./http";
import { dashboardResource } from "./owner";
import { checkTenant, principalOf } from "./principal";
import { refusalBoundary, told } from "./refusal";
import { enterScope, startCall } from "./scope";

/** Who may call it at all: anyone for a public endpoint, else a signed-in viewer of a tenant. */
function signedIn(options: DashOptions, endpoint: DashEndpoint, principal: Principal | null) {
	if (endpoint.access.kind === "public") return;
	if (principal?.channel !== "user") throw new HttpError(401, "UNAUTHORIZED", "Sign in first.");
	checkTenant(options, principal);
}

/**
 * What a call reads for, which the host's context is resolved against: what the endpoint says,
 * else the dashboard its access names, else nothing in particular.
 */
function originOf(endpoint: DashEndpoint, sent: { raw: unknown; body: unknown }): ContextOrigin {
	// An endpoint says it from its parsed body; else its access names it, from the body as sent.
	const said = endpoint.origin?.(sent.body);
	if (said !== undefined) return said;
	if (endpoint.access.kind !== "can") return { kind: "free" };
	const named = endpoint.access.resource(sent.raw);
	return named.kind === "dashboard" ? { kind: "dashboard", id: named.id } : { kind: "free" };
}

/** Whether the host grants the call: its `can` on what the endpoint's access names. */
async function authorize(
	options: DashOptions,
	endpoint: DashEndpoint,
	ctx: { body: unknown; principal: Principal | null; request: Request },
) {
	const { access } = endpoint;
	if (access.kind !== "can" || ctx.principal?.channel !== "user") return;
	const named = access.resource(ctx.body);
	const resource =
		named.kind === "dashboard"
			? await dashboardResource(options, ctx.request, ctx.principal, named.id)
			: named;
	const allowed = await allows(options.access, ctx.principal.viewer, access.verb, resource);
	if (!allowed) throw new HttpError(403, "FORBIDDEN", BASE_ERROR_CODES.FORBIDDEN.message);
}

/**
 * A browser sends its page's origin with every POST. One that is neither this server's nor a
 * trusted one is refused, so another site cannot drive a signed-in viewer's session.
 */
function checkOrigin(options: DashOptions, endpoint: DashEndpoint, request: Request): void {
	if (request.method === "GET" || endpoint.access.kind === "public") return;
	const origin = request.headers.get("origin");
	if (origin === null || origin === new URL(request.url).origin) return;
	if ((options.trustedOrigins ?? []).includes(origin)) return;
	throw new HttpError(
		403,
		"FORBIDDEN",
		`Requests from ${origin} are not trusted. If that is your app, add it to deriveDashboards({ trustedOrigins: ["${origin}"] }).`,
	);
}

async function readBody(request: Request): Promise<unknown> {
	if (request.method === "GET") return Object.fromEntries(new URL(request.url).searchParams);
	try {
		return await request.json();
	} catch {
		throw new HttpError(400, "BODY_INVALID", "The body is not JSON. Send a JSON object.");
	}
}

type Hooks = { before: readonly DashHook[]; after: readonly DashHook[] };

async function runHooks(hooks: readonly DashHook[], path: string, ctx: HookContext) {
	for (const hook of hooks.filter((h) => h.matcher(path))) {
		// Hooks run in plugin order, each after the one before.
		// oxlint-disable-next-line eslint/no-await-in-loop
		await hook.handler(ctx);
	}
}

/**
 * One endpoint for one request: the viewer, the body, the host's context (checked and resolved
 * once, against what the call reads for), access, hooks, then the handler's answer.
 */
async function answer(
	rt: Runtime,
	hooks: Hooks,
	endpoint: DashEndpoint,
	call: { request: Request; viewer?: Viewer | null | undefined; context?: unknown },
) {
	const { request } = call;
	startCall(request);
	const principal = await principalOf(rt.options, request, call.viewer);
	signedIn(rt.options, endpoint, principal);
	const raw = await readBody(request);
	const body = endpoint.parse(raw);
	const origin = originOf(endpoint, { raw, body });
	const scope = await enterScope(rt.options, {
		request,
		principal,
		origin,
		given: "context" in call ? { context: call.context } : undefined,
	});
	return within(rt, hooks, { request, principal, context: scope.context, origin }).run(endpoint, {
		raw,
		body,
	});
}

/** A call once its viewer and context are known: what every endpoint answered inside it shares. */
type Entered = {
	request: Request;
	principal: Principal | null;
	context: unknown;
	origin: ContextOrigin;
};

/**
 * Answers endpoints inside one call: the one it is for, and each that one asks (`AskEndpoint`),
 * every one with its own access and hooks.
 */
function within(rt: Runtime, hooks: Hooks, call: Entered) {
	const { request, principal, context } = call;
	const ask: AskEndpoint = async (endpoint, raw) => {
		const body = endpoint.parse(raw);
		// The host resolves its context for what a call reads for: another subject is another call.
		if (
			rt.options.context?.resolve !== undefined &&
			canonical(originOf(endpoint, { raw, body })) !== canonical(call.origin)
		)
			throw new HttpError(
				400,
				"BODY_INVALID",
				`${endpoint.path} is read under a context of its own here. Ask for it by itself.`,
			);
		const output = await run(endpoint, { raw, body });
		return output;
	};
	const run = async <Body, Output>(
		endpoint: DashEndpoint<string, Body, Output>,
		{ raw, body }: { raw: unknown; body: Body },
	): Promise<Output> => {
		await authorize(rt.options, endpoint, { body: raw, principal, request });
		const ctx = { body, principal, request, context };
		await runHooks(hooks.before, endpoint.path, { ...ctx, path: endpoint.path });
		const output = await endpoint.handler({ ...ctx, ask });
		await runHooks(hooks.after, endpoint.path, afterOf(endpoint, ctx, output));
		return output;
	};
	return { run };
}

/** What an `after` hook is given: the answer too, where it is one value and not a stream. */
const afterOf = (endpoint: DashEndpoint, ctx: EndpointContext<unknown>, result: unknown) =>
	endpoint.respond === "ndjson"
		? { ...ctx, path: endpoint.path }
		: { ...ctx, path: endpoint.path, result };

/** `answer` behind the one boundary every refusal passes, over HTTP and as `api.<name>` alike. */
const run = refusalBoundary(answer);

async function dispatch(
	rt: Runtime,
	hooks: Hooks,
	endpoint: DashEndpoint,
	call: { request: Request; viewer?: Viewer | null | undefined },
): Promise<Response> {
	checkOrigin(rt.options, endpoint, call.request);
	const output = await run(rt, hooks, endpoint, call);
	return endpoint.respond === "ndjson" ? ndjson(output) : json(200, output);
}

/**
 * Calls an endpoint from the host's own server, as better-auth's `auth.api` does: through the
 * same viewer, access check, body schema and hooks as over HTTP, and answers with the value
 * itself. Pass the incoming `request`: the call runs on its URL and headers, so a host that
 * reads the viewer or tenant from the cookie, a header or the host name gets the same answer as
 * over HTTP. `headers` alone works too, on a placeholder URL. Or name the `viewer` outright,
 * as an MCP server or a job does with no request to read one from: every check still runs as
 * that viewer. A refusal throws `HttpError` with its code. There is no browser, so no origin to
 * check.
 */
export function serverCall(rt: Runtime, endpoint: DashEndpoint) {
	const hooks = hooksOf(rt);
	const base = rt.options.basePath ?? "/api/dashboards";
	return (
		input: {
			body?: unknown;
			headers?: HeadersLike;
			request?: Request;
			viewer?: Viewer;
			/** The host's context for this call: it wins over one an incoming `request` carries. */
			context?: unknown;
		} = {},
	) => {
		const headers = new Headers(input.request?.headers);
		for (const [name, value] of new Headers(input.headers)) headers.set(name, value);
		headers.set("content-type", "application/json");
		const get = endpoint.method === "GET";
		const origin =
			input.request === undefined ? "http://server.call" : new URL(input.request.url).origin;
		const request = new Request(`${origin}${base}${endpoint.path}`, {
			method: endpoint.method,
			headers,
			...(get ? {} : { body: JSON.stringify(input.body ?? {}) }),
		});
		return run(rt, hooks, endpoint, {
			request,
			viewer: input.viewer,
			...("context" in input ? { context: input.context } : {}),
		});
	};
}

/** A thrown value as the response that tells it: its code and words, as `told` gives them. */
const errorOf = (rt: Runtime, error: unknown, request: Request): Response =>
	errorResponse(told(rt.options, error, request));

/** Each plugin's hooks, in plugin order. */
function hooksOf(rt: Runtime): Hooks {
	const plugins = rt.options.plugins ?? [];
	return {
		before: plugins.flatMap((p) => p.hooks?.before ?? []),
		after: plugins.flatMap((p) => p.hooks?.after ?? []),
	};
}

/** Every endpoint, the core's and each plugin's; two at one method and path refuse to start. */
function routes(rt: Runtime) {
	const base = rt.options.basePath ?? "/api/dashboards";
	const router = createRouter<DashEndpoint>();
	const plugins = rt.options.plugins ?? [];
	const endpoints: DashEndpoint[] = [
		...Object.values(coreEndpoints(rt)),
		...plugins.flatMap((p) => Object.values(p.endpoints ?? {})),
	];
	for (const endpoint of endpoints) {
		const path = `${base}${endpoint.path}`;
		if (findRoute(router, endpoint.method, path) !== undefined)
			throw new Error(`Two endpoints answer ${endpoint.method} ${endpoint.path}.`);
		addRoute(router, endpoint.method, path, endpoint);
	}
	return { router, hooks: hooksOf(rt) };
}

/**
 * No endpoint answers this: say the method and path, and where the handler is mounted, since
 * the usual cause is mounting it somewhere other than `basePath`.
 */
function notFound(
	rt: Runtime,
	router: Parameters<typeof findRoute<DashEndpoint>>[0],
	method: string,
	path: string,
): HttpError {
	const base = rt.options.basePath ?? "/api/dashboards";
	const other = ["GET", "POST"].find(
		(m) => m !== method && findRoute(router, m, path) !== undefined,
	);
	if (other !== undefined)
		return new HttpError(404, "NOT_FOUND", `${path} answers ${other}, not ${method}.`);
	const where = path.startsWith(base)
		? `No endpoint answers ${method} ${path}.`
		: `${method} ${path} is outside basePath "${base}". Mount the handler there, or set basePath to where it is mounted.`;
	return new HttpError(404, "NOT_FOUND", where);
}

/**
 * Every answer says which contract it keeps, so a client from another release can tell; the
 * header is exposed to cross-origin pages too (the app's CORS still decides who may read).
 */
function stamped(response: Response, request: Request, takesContext: boolean): Response {
	const { headers } = response;
	headers.set("dd-contract", CONTRACT_VERSION);
	// An answer that may depend on a context is never one a shared cache keeps for another,
	// including the answer to a request that sent none.
	if (takesContext || request.headers.has(CONTEXT_HEADER)) headers.append("vary", CONTEXT_HEADER);
	const exposed = headers.get("access-control-expose-headers")?.trim() ?? "";
	const names = new Set(exposed.toLowerCase().split(/\s*,\s*/u));
	const next = exposed ? `${exposed}, dd-contract` : "dd-contract";
	if (!names.has("dd-contract") && !names.has("*"))
		headers.set("access-control-expose-headers", next);
	return response;
}

/**
 * The fetch handler: mount it at `basePath` (default `/api/dashboards`) in any framework
 * that speaks Request and Response. A host whose route has already signed the viewer in passes
 * it (`{ viewer }`, or `null` for none), and `viewer()` is not asked.
 */
export function createHandler(
	rt: Runtime,
): (request: Request, at?: { viewer?: Viewer | null }) => Promise<Response> {
	const { router, hooks } = routes(rt);
	const takes = rt.options.context !== undefined;
	return async (request, at) => {
		const { pathname } = new URL(request.url);
		const match = findRoute(router, request.method, pathname);
		if (match === undefined)
			return stamped(errorResponse(notFound(rt, router, request.method, pathname)), request, takes);
		try {
			const call =
				at !== undefined && "viewer" in at ? { request, viewer: at.viewer } : { request };
			return stamped(await dispatch(rt, hooks, match.data, call), request, takes);
		} catch (error) {
			return stamped(errorOf(rt, error, request), request, takes);
		}
	};
}
