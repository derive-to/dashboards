import type { BASE_ERROR_CODES } from "../error/codes";
import type { MemberId } from "../model/define";
import type { TypedQuery } from "../query/types";
import type { DashOptions } from "./options";
import type { DashEndpoint, DashPlugin } from "./plugin";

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

/** Each plugin's endpoints, under the plugin's id. */
export type PluginEndpoints<P> = P extends readonly [infer Head extends DashPlugin, ...infer Rest]
	? { [K in Head["id"]]: NonNullable<Head["endpoints"]> } & PluginEndpoints<Rest>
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
export type PluginEndpointList<P> = P extends readonly [
	infer Head extends DashPlugin,
	...infer Rest,
]
	? NonNullable<Head["endpoints"]>[keyof NonNullable<Head["endpoints"]>] | PluginEndpointList<Rest>
	: never;

/** Endpoints keyed by the path a client calls them at. */
export type EndpointsByPath<E> = { [X in E as X extends DashEndpoint ? X["path"] : never]: X };

/**
 * What the entry function returns. Everything is inferred from the options literal; `Core`
 * is the library's own endpoints, which the server package passes in.
 */
export type Dash<O extends DashOptions, Core = never> = {
	handler: (request: Request) => Promise<Response>;
	/** The library's calls, and each plugin's endpoints under its id. */
	api: CoreApi & PluginEndpoints<O["plugins"]>;
	$Infer: {
		Member: MemberId<O["model"]>;
		Query: TypedQuery<O["model"]>;
		/** Every endpoint by path, the library's and each plugin's: what a typed client calls. */
		Endpoints: EndpointsByPath<Core | PluginEndpointList<O["plugins"]>>;
	};
	$ERROR_CODES: typeof BASE_ERROR_CODES & PluginErrorCodes<O["plugins"]>;
	options: O;
};

/** The shape of the entry function, `deriveDashboards(options)`. */
export type CreateDash = <const O extends DashOptions>(
	options: O & { plugins?: UniqueIds<O["plugins"]> },
) => Dash<O>;
