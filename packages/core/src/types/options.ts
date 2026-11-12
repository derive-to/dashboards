import type { Doc } from "../document/types";
import type { BASE_ERROR_CODES } from "../error/codes";
import type { MemberId } from "../model/define";
import type { Model } from "../model/types";
import type { CompositionPolicy } from "../query/compose";
import type { TypedQuery } from "../query/types";
import type { DashPlugin } from "./plugin";
import type { Awaitable, ConnectionId, IanaZone, WeekStart } from "./primitives";
import type { SemanticProvider } from "./provider";
import type { CanFn, Viewer } from "./viewer";

/** A connection handle. Its shape belongs to the adapter or source that reads it. */
export type Handle = object;

/**
 * A key-value store the host already runs (Redis, Workers KV), shared by every instance. The
 * result cache and its epochs live here when it is given; otherwise in this process's memory.
 */
export type SecondaryStorage = {
	get(key: string): Awaitable<string | null>;
	/** `ttl` is in seconds. */
	set(key: string, value: string, ttl?: number): Awaitable<void>;
	delete(key: string): Awaitable<void>;
};

/** A dashboard defined in code, with a stable key and stable widget and control ids. */
export type CodeDashboard = { key: string; document: Doc };

export type DashOptions = {
	appName?: string;
	basePath?: string;
	/**
	 * Where dashboards are stored, per request where the runtime needs it. Dashboards defined
	 * in code need no database.
	 */
	database?: Handle | ((request: Request) => Handle);
	/** Dashboards defined in code: every tenant sees them at version 0 until it customizes one. */
	dashboards?: readonly CodeDashboard[];
	model: Model;
	/** The physical connections the model's sources name. */
	sources: Record<ConnectionId, Handle | ((request: Request) => Handle)>;
	viewer: (request: Request) => Awaitable<Viewer | null>;
	/** `can` is required. Access is never open by default. */
	access: { can: CanFn; sensitive?: (viewer: Viewer, member: string) => boolean };
	provider?: SemanticProvider;
	plugins?: readonly DashPlugin[];
	query?: { deadlineMs?: number; maxRows?: number; maxBatch?: number };
	/**
	 * The result cache: off unless given. A result is fresh for `ttl` seconds and served stale,
	 * while it refreshes, for `staleTtl` more. A range that includes the current unit ends at
	 * now floored to `quantum` seconds (default 60), so equal requests share one answer.
	 * `api.cache.invalidate` drops a tenant's results for the sources that changed.
	 */
	cache?: { ttl?: number; staleTtl?: number; quantum?: number };
	secondaryStorage?: SecondaryStorage;
	advanced?: {
		/** Where background work (a stale result's refresh) runs: `ctx.waitUntil` on Workers. */
		backgroundTasks?: { handler: (task: Promise<unknown>) => void };
	};
	time?: { timezone?: IanaZone; weekStart?: WeekStart; fiscalYearStartMonth?: number };
	/** The request's now. Defaults to the system clock; tests and samples pin it. */
	now?: () => Date;
	compose?: CompositionPolicy;
	trustedOrigins?: readonly string[];
};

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
