import type { RawError } from "../error/codes";
import type { ComposeCtx, ComposeDelta } from "../query/compose";
import type { WireQuery } from "../query/types";
import type { Awaitable } from "./primitives";
import type { Principal, Resource, Verb } from "./viewer";

/** What an endpoint requires of the caller. Every endpoint must say; there is no default. */
export type EndpointAccess =
	| { kind: "public" }
	| { kind: "signed_in" }
	| { kind: "can"; verb: Verb; resource: (body: unknown) => Resource };

export type EndpointContext<Body> = { body: Body; principal: Principal | null; request: Request };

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
	handler(ctx: EndpointContext<Body>): Awaitable<Output>;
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
 * A plugin is a plain object. It can add endpoints, hooks, AND filters (through `compose`),
 * error codes and a slice of the document; tables of its own are not supported yet.
 * It never holds a lock, a required filter or a row policy, so it cannot remove one.
 */
export type DashPlugin = {
	id: string;
	version: string;
	endpoints?: Record<string, DashEndpoint>;
	hooks?: { before?: readonly DashHook[]; after?: readonly DashHook[] };
	/** May only return additions. The query it receives is read-only. */
	compose?: (query: Readonly<WireQuery>, ctx: ComposeCtx) => ComposeDelta | undefined;
	document?: DocumentSlice;
	$ERROR_CODES?: Record<string, RawError>;
};
