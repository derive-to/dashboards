import type { ContextInputOf } from "../context/types";
import type { BASE_ERROR_CODES } from "../error/codes";
import type { MemberId } from "../model/define";
import type { TypedQuery } from "../query/types";
import type { DashInput } from "./options";
import type { DashEndpoint, DashPlugin } from "./plugin";
import type { DashboardStore } from "./store";
import type { Viewer } from "./viewer";

type HasDuplicateId<P, Seen = never> = P extends readonly [
	infer Head extends { id: string },
	...infer Rest,
]
	? Head["id"] extends Seen
		? true
		: HasDuplicateId<Rest, Seen | Head["id"]>
	: false;

/** Resolves to `never` when two plugins in the tuple share an id, so the call does not compile. */
export type UniqueIds<P> = HasDuplicateId<P> extends true ? never : P;

/** Request headers, as the host has them: a `Headers`, or a plain record. */
export type HeadersLike = Headers | Record<string, string>;

/**
 * An endpoint called from the host's server: its body in (none for a GET), run on the incoming
 * `request` (its URL and headers) or on `headers` alone, its answer out.
 */
/**
 * A call checked by its input where it is made, and still a server's call wherever any server is
 * taken (`addDashboardTools(dash)`): its input is read both ways, as a method's is.
 */
type Call<I, R> = { call(input: I): R }["call"];

export type ServerCall<X, Ctx = unknown> =
	X extends DashEndpoint<string, infer Body, infer Output, infer Method>
		? Call<
				Method extends "GET"
					? { headers?: HeadersLike; request?: Request; viewer?: Viewer; context?: Ctx } | undefined
					: {
							body: Body;
							headers?: HeadersLike;
							request?: Request;
							viewer?: Viewer;
							context?: Ctx;
						},
				Promise<Awaited<Output>>
			>
		: never;

/** A record of endpoints as server-side calls, by the same names. */
export type ServerCalls<R, Ctx = unknown> = { [K in keyof R]: ServerCall<R[K], Ctx> };

/** Each plugin's endpoints as server-side calls, under the plugin's id. */
export type PluginEndpoints<P, Ctx = unknown> = P extends readonly [
	infer Head extends DashPlugin,
	...infer Rest,
]
	? { [K in Head["id"]]: ServerCalls<NonNullable<Head["endpoints"]>, Ctx> } & PluginEndpoints<
			Rest,
			Ctx
		>
	: unknown;

export type PluginErrorCodes<P> = P extends readonly [infer Head extends DashPlugin, ...infer Rest]
	? NonNullable<Head["$ERROR_CODES"]> & PluginErrorCodes<Rest>
	: unknown;

/** The library's own server-side calls. */
export type CoreApi = {
	cache: {
		/**
		 * Call after a write: drops the tenant's cached answers that read any of `sources`
		 * (every source when absent). Answers already sent are not recalled.
		 */
		invalidate: (a: {
			tenant: Record<string, string>;
			sources?: readonly string[];
		}) => Promise<void>;
	};
};

/** Every endpoint each plugin in the tuple adds. */
type PluginEndpointList<P> = P extends readonly [infer Head extends DashPlugin, ...infer Rest]
	? NonNullable<Head["endpoints"]>[keyof NonNullable<Head["endpoints"]>] | PluginEndpointList<Rest>
	: never;

/** Endpoints keyed by the path a client calls them at. */
export type EndpointsByPath<E> = { [X in E as X extends DashEndpoint ? X["path"] : never]: X };

/**
 * What the entry function returns. Everything is inferred from the options literal; `Core`
 * is the library's own endpoints by name, which the server package passes in.
 */
export type Dash<O extends DashInput, Core = undefined> = {
	/**
	 * The fetch handler. A host whose route signed the viewer in already passes it (`{ viewer }`,
	 * or `null` for none), and `viewer()` is not asked.
	 */
	handler: (request: Request, at?: { viewer?: Viewer | null }) => Promise<Response>;
	/**
	 * Server-side calls: the cache, each of the library's endpoints by name, and each plugin's
	 * under its id, through the same access and hooks as over HTTP.
	 */
	api: CoreApi &
		(Core extends object ? ServerCalls<Core, ContextInputOf<O>> : unknown) &
		PluginEndpoints<O["plugins"], ContextInputOf<O>>;
	$Infer: {
		Member: MemberId<O["model"]>;
		Query: TypedQuery<O["model"]>;
		/** The context a client sends (`DashboardsProvider`'s `context`): the schema's input. */
		Context: ContextInputOf<O>;
		/** Every endpoint by path, the library's and each plugin's: what a typed client calls. */
		Endpoints: EndpointsByPath<
			(Core extends object ? Core[keyof Core] : never) | PluginEndpointList<O["plugins"]>
		>;
	};
	$ERROR_CODES: typeof BASE_ERROR_CODES & PluginErrorCodes<O["plugins"]>;
	/**
	 * Any endpoint by its path, as `api` calls it by name: what an agent's tool reaches every
	 * endpoint through, plugins' included. A streamed answer comes back as its lines.
	 */
	call: (path: string, input?: ServerCallInput) => Promise<unknown>;
	/** Every endpoint's path and method, the library's and each plugin's. */
	routes: readonly { path: string; method: "GET" | "POST" }[];
	/**
	 * The store behind the endpoints, for the host's own code: saving a whole document (an import,
	 * a template, its own editor) and following versions out. It checks documents, never who is
	 * asking: that is the host's to decide first. A host whose `database` is made per request
	 * passes that request.
	 */
	store: (request?: Request) => DashboardStore;
	options: O;
};

/** What a server-side call takes besides the body: the request, its headers, or the viewer outright. */
export type ServerCallInput = {
	body?: unknown;
	headers?: HeadersLike;
	request?: Request;
	viewer?: Viewer;
	/** The host's context for this call, checked and resolved as a request's; it wins over a header. */
	context?: unknown;
};
