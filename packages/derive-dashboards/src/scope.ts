import {
	admitJson,
	CONTEXT_HEADER,
	type ContextOrigin,
	ContextShapeError,
	contextKeyOf,
	type DashOptions,
	decodeContext,
	encodeContext,
	type Json,
	type Principal,
} from "@derive-to/dashboards-core";
import { sha256 } from "./cache";
import { HttpError } from "./http";
import { startOver } from "./once";

// A request's scope: the host's context for one endpoint call, read from its header (or given
// to a server call), checked by the host's schema, resolved once against the signed-in viewer
// and what the call reads for, and frozen. This is the one place a context is read; everything
// after finds the call's scope by its request or by its principal's viewer, which are both made
// once per call (`principalOf` builds a new viewer each time), so no path parses it twice and no
// call sees another's.

export type Scope = {
	/** The resolved context the host's callbacks read; undefined without one. */
	context: unknown;
	/** What it is keyed by: a hash of the resolved context, or "absent". */
	key: string;
};

/** The scope of a call with no context: what a host without `context` always has. */
export const NO_SCOPE: Scope = Object.freeze({ context: undefined, key: "absent" });

const byRequest = new WeakMap<Request, Scope>();
/** The picks each call carries, as they came: before the host's schema and `resolve`. */
const sent = new WeakMap<Request, Json>();
const byViewer = new WeakMap<object, { request: Request; scope: Scope }>();

/**
 * Whatever this viewer's call has been told so far is asked again from here: the host's grants
 * and what the host loaded for them (`perRequest`). Every check a write passes begins with it.
 */
export function askAgain(viewer: object): void {
	startOver(viewer);
	const call = byViewer.get(viewer);
	if (call !== undefined) startOver(call.request);
}

/**
 * A request handled again is another call, told nothing of the last one's. What the host loaded
 * for a request before handing it over (to sign the viewer in) is this call's own, and is kept.
 */
export function startCall(request: Request): void {
	if (byRequest.has(request)) startOver(request);
}

/** Whether a viewer is a call's own, made for it: what its answers may be kept by. */
export const isCalling = (viewer: object): boolean => byViewer.has(viewer);

/** The scope a request's call runs under. */
export const scopeOf = (request: Request | undefined): Scope =>
	(request === undefined ? undefined : byRequest.get(request)) ?? NO_SCOPE;

/** The context a call carries, as its header writes it, wherever it was given; null without one. */
export const sentContext = (request: Request): string | null => {
	const picks = sent.get(request);
	return picks === undefined ? null : encodeContext(picks);
};

/** The key of the context a principal's call runs under: "absent" off a signed-in call. */
export const scopeKeyOf = (principal: Principal): string =>
	principal.channel === "user"
		? (byViewer.get(principal.viewer)?.scope.key ?? NO_SCOPE.key)
		: NO_SCOPE.key;

/**
 * The resolved context as a host callback's `context`. The options type it `never` so each
 * host's own type (`defineContext`) is the one its callbacks see; the value is the one `resolve`
 * returned for the call, which is the host's own type.
 */
export const forHost = (context: unknown): never =>
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- see above: the host's own resolved value
	context as never;

/**
 * What a grant check gives the host's `can` and `sensitive`, found by the viewer they are asked
 * about: the call's request and resolved context. Undefined outside a call (a check at start).
 */
export const callAtOf = (viewer: object): { request: Request; context: never } | undefined => {
	const call = byViewer.get(viewer);
	return call === undefined
		? undefined
		: { request: call.request, context: forHost(call.scope.context) };
};

/**
 * Refuses the context from inside `resolve`: `"invalid"` is `400 CONTEXT_INVALID`, `"forbidden"`
 * is `403 CONTEXT_FORBIDDEN`. The message is shown to the viewer as written, so it must name no
 * picks, no saved contents and no detail of the host's own checks.
 */
export function refuseContext(kind: "invalid" | "forbidden", message: string): never {
	throw kind === "forbidden"
		? new HttpError(403, "CONTEXT_FORBIDDEN", message)
		: new HttpError(400, "CONTEXT_INVALID", message);
}

const shapeRefusal = (error: unknown): never => {
	if (error instanceof ContextShapeError) throw new HttpError(400, error.code, error.message);
	throw error;
};

/** The picks a call carries: given outright to a server call, else read from its header. */
function picksOf(request: Request, given: { context?: unknown } | undefined): Json | undefined {
	try {
		// Given to a server call, even as undefined (none), it wins over the request's header.
		if (given !== undefined && "context" in given)
			return given.context === undefined ? undefined : admitJson(given.context);
		const header = request.headers.get(CONTEXT_HEADER);
		return header === null ? undefined : decodeContext(header);
	} catch (error) {
		return shapeRefusal(error);
	}
}

/** The picks as the host's schema reads them, or `400 CONTEXT_INVALID` naming where they do not fit. */
async function checked(
	schema: NonNullable<DashOptions["context"]>["schema"],
	picks: Json | undefined,
) {
	const result = await schema["~standard"].validate(picks);
	if (result.issues === undefined) return result.value;
	const where = result.issues[0]?.path?.map((p) => String(typeof p === "object" ? p.key : p));
	const at =
		where === undefined || where.length === 0 ? "the context" : `context.${where.join(".")}`;
	throw new HttpError(400, "CONTEXT_INVALID", `${at} does not fit what this server takes.`);
}

/**
 * Enters a call's scope: its picks checked and resolved against the signed-in viewer and what
 * it reads for, frozen, keyed, and found from here on by the request and the viewer. A host
 * with no `context` refuses a call that sends one, since nothing would read it.
 */
export async function enterScope(
	options: DashOptions,
	call: {
		request: Request;
		principal: Principal | null;
		origin: ContextOrigin;
		given?: { context?: unknown } | undefined;
	},
): Promise<Scope> {
	const picks = picksOf(call.request, call.given);
	if (picks !== undefined) sent.set(call.request, picks);
	const host = options.context;
	if (host === undefined) {
		if (picks !== undefined)
			throw new HttpError(400, "CONTEXT_INVALID", "This server takes no context.");
		return remember(call, NO_SCOPE);
	}
	const value = await checked(host.schema, picks);
	const resolved =
		host.resolve === undefined
			? value
			: await host.resolve(value, {
					principal: call.principal,
					request: call.request,
					origin: call.origin,
				});
	// Nothing resolved is no context: what a call with none reads.
	if (resolved === undefined) return remember(call, NO_SCOPE);
	const frozen = jsonFromResolve(resolved);
	return remember(
		call,
		Object.freeze({ context: frozen, key: await sha256(contextKeyOf(frozen)) }),
	);
}

/** What `resolve` returned, as JSON: anything else is the host's bug, a 500 told to `onError`. */
function jsonFromResolve(resolved: unknown): Json {
	try {
		return admitJson(resolved);
	} catch (error) {
		const why = error instanceof Error ? error.message : String(error);
		throw new Error(`context.resolve returned what JSON cannot hold: ${why}`, { cause: error });
	}
}

function remember(call: { request: Request; principal: Principal | null }, scope: Scope): Scope {
	byRequest.set(call.request, scope);
	if (call.principal?.channel === "user")
		byViewer.set(call.principal.viewer, { request: call.request, scope });
	return scope;
}
