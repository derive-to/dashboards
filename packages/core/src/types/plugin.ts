import type { ContextOrigin } from "../context/types";
import type { RawError } from "../error/codes";
import type { Awaitable } from "./primitives";
import type { Principal, Resource, Verb } from "./viewer";

/** What an endpoint requires of the caller. Every endpoint must say; there is no default. */
export type EndpointAccess =
	| { kind: "public" }
	| { kind: "signed_in" }
	| { kind: "can"; verb: Verb; resource: (body: unknown) => Resource };

export type EndpointContext<Body> = {
	body: Body;
	principal: Principal | null;
	request: Request;
	/** The host's resolved context for this call (`DashOptions.context`); undefined without one. */
	context?: unknown;
};

/**
 * Answers another endpoint inside this call, for this caller: its own body check, access, hooks
 * and refusal, under the viewer and context the call already has. So an endpoint made of others
 * (`/dashboards/open`) allows and refuses exactly what each would by itself.
 */
export type AskEndpoint = <Body, Output>(
	endpoint: DashEndpoint<string, Body, Output>,
	body: unknown,
) => Promise<Output>;

/**
 * `parse` and `handler` are method signatures on purpose: TypeScript compares methods
 * bivariantly, so an endpoint with a specific body still fits where any endpoint is
 * expected (a plugin's endpoint map) and keeps its exact types for inference.
 */
export type DashEndpoint<
	Path extends string = string,
	Body = unknown,
	Output = unknown,
	Method extends "GET" | "POST" = "GET" | "POST",
> = {
	path: Path;
	method: Method;
	access: EndpointAccess;
	/**
	 * How the output is sent: one JSON body (the default), or `ndjson`, where the handler
	 * returns an async iterable and each value is written as one line as soon as it is ready.
	 */
	respond?: "json" | "ndjson";
	/** Checks and narrows the request body. Throws on a body it does not accept. */
	parse(input: unknown): Body;
	/**
	 * What the call reads for, which the host's context is resolved against: a dashboard named
	 * in the body, or (the default) nothing in particular.
	 */
	origin?(body: Body): ContextOrigin;
	/**
	 * The body that asks this endpoint about one dashboard. An endpoint that has it may be read
	 * with a dashboard as it opens (`OpenRequest.beside`).
	 */
	beside?(dashboardId: string): unknown;
	handler(ctx: EndpointContext<Body> & { ask: AskEndpoint }): Awaitable<Output>;
};

/**
 * Declares an endpoint. `access` is required by type, so an endpoint with no access rule
 * does not compile.
 */
export function createDashEndpoint<
	const Path extends string,
	Body,
	Output,
	const Method extends "GET" | "POST",
>(
	path: Path,
	options: Omit<DashEndpoint<Path, Body, Output, Method>, "path">,
): DashEndpoint<Path, Body, Output, Method> {
	return { path, ...options };
}

/**
 * What a hook sees: the request as the endpoint saw it, and, in an `after` hook, the answer it
 * gave (`result`), so a host can act on what happened: log who published which version, tell
 * a channel an agent changed a dashboard. A streamed answer (`ndjson`) has no `result`.
 */
export type HookContext = EndpointContext<unknown> & {
	/** The endpoint's path, as the plugin and core declare it: "/dashboards/draft/publish". */
	path: string;
	result?: unknown;
};

export type DashHook = {
	matcher: (path: string) => boolean;
	handler: (ctx: HookContext) => Awaitable<void>;
};

/** A plugin's own slice of the dashboard document, under `ext.<key>`. */
export type DocumentSlice = {
	key: string;
	version: number;
	/** Checks and narrows the slice. Throws on a slice it does not accept. */
	parse: (input: unknown) => unknown;
};

/**
 * A plugin is a plain object. It can add endpoints, hooks, error codes and a slice of the
 * document; tables of its own are not supported yet.
 * It never holds a lock, a required filter or a row policy, so it cannot remove one.
 */
export type DashPlugin = {
	id: string;
	version: string;
	endpoints?: Record<string, DashEndpoint>;
	hooks?: { before?: readonly DashHook[]; after?: readonly DashHook[] };
	document?: DocumentSlice;
	$ERROR_CODES?: Record<string, RawError>;
};
