import type { HostContext } from "../context/types";
import type { Doc } from "../document/types";
import type { CustomSource } from "../engine/custom/request";
import type { QueryProvider } from "../engine/provider/request";
import type { WidgetKind } from "../kinds/types";
import type { Model } from "../model/types";
import type { CompositionPolicy } from "../query/compose";
import type { ItemLinks } from "../query/drill/links";
import type { CodeDashboard } from "./dashboard";
import type { Mirror } from "./mirror";
import type { DashPlugin } from "./plugin";
import type { Awaitable, ConnectionId, IanaZone, WeekStart } from "./primitives";
import type { QueryConnection } from "./source";
import type { DashAdapter, Tenant } from "./store";
import type { CanFn, Viewer } from "./viewer";

/** A dashboard a host serves from its own store (`DashOptions.hosted`). */
export type HostedDashboard = {
	title: string;
	description?: string;
	/** The host's version of it: a different number tells clients it changed. */
	version: number;
	/** The document, as a stored version holds it; checked on every read. */
	document: unknown;
};

/** Where the host's own dashboards are found: one by id, or none for an id it does not keep. */
export type HostedDashboards<C = unknown> = {
	get(
		id: string,
		at: {
			request: Request;
			tenant: Tenant;
			context: C;
			/**
			 * The widgets this request runs, when it runs only some (a tile, a tile stream, a
			 * tile's records), never empty and each named once. The host may then serve a document
			 * holding just these widgets, each as the whole document holds it, with the controls
			 * and scope and a tab that lays them out; the document is checked as any other.
			 * Absent: serve the whole document.
			 */
			widgets?: readonly string[];
		},
	): Awaitable<HostedDashboard | null>;
};

/** What a per-request connection or store is given besides the request: the host's context. */
export type RequestAt<C = unknown> = { context: C };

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

/** What a source reads through: a database, a host's data layer, or a host's query engine. */
export type Connection = QueryConnection | CustomSource | QueryProvider;

export type DashOptions = {
	basePath?: string;
	/**
	 * Where dashboards are stored: a store (`postgresStore`), or a
	 * function giving one per request where the runtime needs it (Workers). Dashboards defined
	 * in code need no database.
	 */
	database?: DashAdapter | ((request: Request, at: RequestAt<never>) => DashAdapter);
	/**
	 * Fills a saved document in for one viewer before it is shown or run: a value the host works
	 * out per person or per context, such as the site they are at. Editing and saving always use
	 * the document as saved. It may change titles, options, queries and what a widget is drawn as
	 * (a kind that says a viewer may not see it), never which tabs, widgets, controls or lock
	 * there are. `widgets` names the ones this read runs, when it runs only some: the others may
	 * stay as saved.
	 */
	resolveDocument?: (
		document: Doc,
		at: { request: Request; viewer: Viewer; context: never; widgets?: readonly string[] },
	) => Awaitable<Doc>;
	/**
	 * A copy of every dashboard kept in step in the same database (`Mirror`): for a product
	 * moving onto the library while its own dashboard table is still read and written.
	 */
	mirror?: Mirror;
	/** Off by default. Writes one `dd_query_log` row per answered query, for `check --perf`. */
	queryLog?: boolean;
	/**
	 * Dashboards defined in code: every tenant sees them at version 0 until it customizes one.
	 * Typed by the model (`defineDashboard`), and each widget's kind is checked at start.
	 */
	dashboards?: readonly CodeDashboard[];
	/**
	 * Dashboards the host keeps in its own store, served read-only by id: the library opens
	 * them, runs their tiles, drills and notes, and the host edits them in its own editor. Asked
	 * after the stored dashboards, before a 404. The document is checked as a stored one is.
	 */
	hosted?: HostedDashboards<never>;
	/**
	 * The kinds your own renderers draw, besides the library's (`LIBRARY_WIDGET_KINDS`): a code
	 * dashboard's widget of any other kind is refused at start, naming the kinds there are.
	 */
	widgetKinds?: readonly string[];
	/**
	 * Your own kinds of widget (`defineKind`): a widget's options are checked with its kind's
	 * schema on every write, and a code dashboard may use them with no `widgetKinds`.
	 */
	kinds?: readonly WidgetKind[];
	/** The effective renderer kinds of the paired dashboard UI, for agent discovery. */
	rendererKinds?: readonly string[];
	model: Model;
	/**
	 * The connections the model's sources read, by the name each source gives (`in`): a
	 * database (`postgresConnection(...)`), a host's own data layer (`customSource(...)`), a
	 * host's own query engine (`queryProvider(...)`), or a function giving one per request.
	 */
	connections: Record<
		ConnectionId,
		Connection | ((request: Request, at: RequestAt<never>) => Connection)
	>;
	/** Who signed in, from the host's own session. Identity only: it never sees the context. */
	viewer: (request: Request) => Awaitable<Viewer | null>;
	/**
	 * The host's context (`HostContext`): one JSON value the host's provider sets, checked and
	 * resolved here once per request, and given to every callback below as `context`. Use
	 * `defineContext({ schema, resolve })` so each callback's `context` is typed.
	 */
	context?: HostContext;
	/**
	 * The key for everything the server seals or signs: records and Items cursors, a drill's
	 * execution, its sealed answers and selections, and hidden item ids. Optional: without it,
	 * each process makes its own key, so a drill link or cursor opens only on the process that
	 * gave it and stops working after a restart. Set one shared secret in production, and
	 * whenever several instances serve the same app; the server warns at startup without one.
	 * At least `MIN_SECRET_BYTES` (32) bytes, such as `openssl rand -base64 32`: it is hashed
	 * into 256-bit keys, so a shorter one is a weaker key than they hold, and is refused.
	 */
	secret?: string;
	/**
	 * Who may do what. `can` is required: access is never open by default.
	 *
	 * `sensitive` decides who reads a member the model marks `sensitive: true`, and every other
	 * member that shows the same column; with none, nobody does.
	 *
	 * `everyRead: true` asks `can` about each source and member on every read, for the person
	 * reading: a dashboard's tiles, the rows behind them, a filter's list, a drill and an agent's
	 * tools, as a free query is always asked. Left out, a dashboard's own tiles run under `view`
	 * on the dashboard alone, so everyone who may open a dashboard sees all of it.
	 */
	access: {
		can: CanFn<never>;
		sensitive?: (
			viewer: Viewer,
			member: string,
			at?: { request: Request; context: never },
		) => boolean;
		everyRead?: boolean;
	};
	plugins?: readonly DashPlugin[];
	/**
	 * `concurrency`: how many tiles (or batch queries) of one request run at once, each on its
	 * own connection when the connection runs transactions; default 6. The rest start as those
	 * finish, and every answer still streams as soon as it is ready. A host whose provider sets
	 * `combines` or `answerMany` sets it up to the tiles one request reads (50), so every tile's
	 * read can go in one call.
	 *
	 * `batchWaitMs`: how long a provider's reads wait for others before they are sent, from the
	 * first one queued; default 10, `0` for one turn of the event loop. Only for a provider that
	 * sets `combines` or `answerMany`.
	 */
	query?: {
		deadlineMs?: number;
		maxRows?: number;
		maxBatch?: number;
		concurrency?: number;
		batchWaitMs?: number;
		/** Static custom connections with repeatable grouped reads for a tile request. */
		shareReads?: readonly ConnectionId[];
		/**
		 * Whether `/dashboards/slices` serves a tab's slices, for a client that answers tiles in
		 * the browser (the provider's `local`). Off unless true: it serves none, and every tile
		 * is answered here.
		 */
		slices?: boolean;
	};
	/**
	 * The result cache: off unless given. A result is fresh for `ttl` seconds and served stale,
	 * while it refreshes, for `staleTtl` more. A range that includes the current unit ends at
	 * now floored to `quantum` seconds (default 60; a whole number of seconds, 1 or more), so
	 * equal requests share one answer.
	 * `api.cache.invalidate` drops a tenant's results for the sources that changed.
	 */
	cache?: { ttl?: number; staleTtl?: number; quantum?: number };
	secondaryStorage?: SecondaryStorage;
	/**
	 * Called with any error the library did not expect, before it answers 500 `INTERNAL`, or, in
	 * a stream of tiles or queries, before that one's line says `INTERNAL`.
	 * Defaults to `console.error`; send it to your own logger.
	 */
	onError?: (error: unknown, request: Request) => void;
	advanced?: {
		/** Where background work (a stale result's refresh) runs: `ctx.waitUntil` on Workers. */
		backgroundTasks?: { handler: (task: Promise<unknown>) => void };
	};
	time?: {
		/** The zone days are counted in, for every viewer: one zone, so everyone sees the same days. */
		timezone?: IanaZone;
		/**
		 * Let a viewer switch to their own zone, for themselves: their requests carry it in
		 * `ZONE_HEADER`. The standard view stays one zone for everyone (the dashboard's, then
		 * `timezone`, then UTC). Off by default.
		 */
		viewerZone?: boolean;
		/**
		 * The first day of a week (0 Sunday, 1 Monday, 6 Saturday), or how to read it for the request
		 * that asks: a host whose week start is each tenant's own setting reads it there.
		 */
		weekStart?: WeekStart | ((at: { request?: Request; context: never }) => WeekStart);
		fiscalYearStartMonth?: number;
	};
	/** The request's now. Defaults to the system clock; tests and samples pin it. */
	now?: () => Date;
	compose?: CompositionPolicy;
	trustedOrigins?: readonly string[];
	/**
	 * Where each source's items open in your app, `{ order: "/orders/{id}" }`: the links an agent's
	 * drill answers carry (`dashboards_query` rows). The React UI takes the same map as a prop.
	 */
	itemLinks?: ItemLinks;
	/**
	 * Drill-in: answers carry what a click drills, and the drill endpoints answer. On by default;
	 * `false` turns it off for the whole server: answers carry nothing to drill, the drill
	 * endpoints refuse (`DRILL_DENIED`, naming this option) and the React UI shows no drill and no
	 * Rows. A source or field with `drill: false` in the model is kept out on its own.
	 */
	drill?: boolean;
};
/**
 * What `deriveDashboards` infers its options against: `DashOptions` with the options that are a
 * value or a function of the context (`time.weekStart`, `database`, each connection) left open,
 * so each is typed only by the host's context.
 */
export type DashInput = Omit<DashOptions, "time" | "database" | "connections"> & {
	time?: Omit<NonNullable<DashOptions["time"]>, "weekStart"> & { weekStart?: unknown };
	database?: unknown;
	connections: Record<ConnectionId, unknown>;
};
