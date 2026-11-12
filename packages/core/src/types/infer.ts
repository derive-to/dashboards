import type { BASE_ERROR_CODES } from "../error/codes";
import type { MemberId } from "../model/define";
import type { TypedQuery } from "../query/types";
import type { DashOptions } from "./options";
import type { DashPlugin } from "./plugin";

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

/** What the entry function returns. Everything is inferred from the options literal. */
export type Dash<O extends DashOptions> = {
	handler: (request: Request) => Promise<Response>;
	api: PluginEndpoints<O["plugins"]>;
	$Infer: { Member: MemberId<O["model"]>; Query: TypedQuery<O["model"]> };
	$ERROR_CODES: typeof BASE_ERROR_CODES & PluginErrorCodes<O["plugins"]>;
	options: O;
};

/** The shape of the entry function, `deriveDashboards(options)`. */
export type CreateDash = <const O extends DashOptions>(
	options: O & { plugins?: UniqueIds<O["plugins"]> },
) => Dash<O>;
