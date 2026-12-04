import type { Awaitable } from "../types/primitives";
import type { Principal } from "../types/viewer";

/**
 * The Standard Schema interface (standardschema.dev), as zod, valibot and arktype implement it:
 * the kit checks a host's context with whichever the host uses, and depends on none of them.
 */
export interface StandardSchemaV1<Input = unknown, Output = Input> {
	readonly "~standard": {
		readonly version: 1;
		readonly vendor: string;
		readonly validate: (
			value: unknown,
		) => StandardSchemaResult<Output> | Promise<StandardSchemaResult<Output>>;
		readonly types?: { readonly input: Input; readonly output: Output } | undefined;
	};
}

export type StandardSchemaResult<Output> =
	| { readonly value: Output; readonly issues?: undefined }
	| {
			readonly issues: readonly {
				readonly message: string;
				readonly path?: readonly (PropertyKey | { readonly key: PropertyKey })[] | undefined;
			}[];
	  };

/**
 * What an endpoint reads for: one dashboard (its document, tiles, drills, records, control
 * values and notes), or nothing in particular (a free query, metadata, the builder).
 */
export type ContextOrigin = { kind: "dashboard"; id: string } | { kind: "free" };

/** What `resolve` knows of the request: who signed in, the request, and what it reads for. */
export type ResolveAt = {
	/** Who signed in; null on a public link, where nobody has. */
	principal: Principal | null;
	request: Request;
	origin: ContextOrigin;
};

/**
 * A host's context: one JSON value its provider sets (`context`), sent with every request.
 *
 * - `schema` checks what the browser sent (any Standard Schema). Its input type is the client's
 *   `context` type. A value it refuses is `400 CONTEXT_INVALID`.
 * - `resolve` (optional) turns the checked picks into what the host's callbacks read, once per
 *   endpoint call, after sign-in: a saved search loaded, a permission checked. It returns plain
 *   JSON, and may refuse with `refuseContext`. Without it, callbacks read the checked picks.
 * - `cacheable: true` says the resolved context and the viewer decide every answer, so the
 *   answer cache may keep them. Off by default: a host with a context reads past the cache.
 *
 * It is the viewer's choices, never identity: `viewer` never sees it, and locks, tenant scope
 * and row policy apply whatever it says.
 */
export type HostContext<Picks = unknown, Resolved = Picks, Input = unknown> = {
	schema: StandardSchemaV1<Input, Picks>;
	resolve?(picks: Picks, at: ResolveAt): Awaitable<Resolved>;
	cacheable?: boolean;
};

/**
 * A host's context with its types worked out from the schema and `resolve`, so every callback's
 * `context` is typed: `context: defineContext({ schema, resolve })`.
 */
export const defineContext = <Picks, Resolved = Picks, Input = Picks>(
	context: HostContext<Picks, Resolved, Input>,
): HostContext<Picks, Resolved, Input> => context;

/** The resolved context's type for a host's options: `resolve`'s result, else the schema's output. */
export type ContextOf<O> = O extends { context?: infer C }
	? C extends HostContext<infer P, infer R, infer _I>
		? unknown extends R
			? P
			: Awaited<R>
		: undefined
	: undefined;

/** The context a client sends for a host's options: the schema's input. */
export type ContextInputOf<O> = O extends { context?: infer C }
	? C extends HostContext<unknown, unknown, infer I>
		? I
		: never
	: never;
