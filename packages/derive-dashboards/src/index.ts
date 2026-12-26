import {
	type Awaitable,
	BASE_ERROR_CODES,
	type CanFn,
	type CodeDashboard,
	type ComposeCtx,
	type CompositionPolicy,
	type Connection,
	type ContextOf,
	type Dash,
	type DashAdapter,
	type DashboardStore,
	type DashEndpoint,
	type DashInput,
	type DashOptions,
	type DashPlugin,
	type Doc,
	type HostedDashboards,
	type ItemLinksFor,
	kindsWith,
	linkTemplateIssues,
	type RequestAt,
	type RequiredEntry,
	refuseStart,
	registeredKindIssues,
	type ServerCallInput,
	type SourceName,
	type StartIssue,
	type UniqueIds,
	type Viewer,
	type ViewerFor,
	validateModel,
	type WeekStart,
	widgetKindIssues,
} from "@derive-to/dashboards-core";
import { drillModel } from "@derive-to/dashboards-core/internal";
import { dashOptionIssues } from "@derive-to/dashboards-core/schema";
import { createCache } from "./cache";
import { cursorKey, macKey } from "./cursor-seal";
import { isCustomSource } from "./custom-source";
import { type CheckedDashboard, checkedDashboards } from "./dashboard-documents";
import { warnSecretAtStart } from "./drill-secret";
import { storeFor } from "./editing";
import { coreEndpoints } from "./endpoints/index";
import type { Runtime } from "./execute";
import { AccessOptionError } from "./grant";
import { createHandler, serverCall } from "./handler";
import { HttpError, isAsyncIterable } from "./http";
import { isSource } from "./reading";

export {
	defineDashboard,
	START_REFUSALS,
	StartError,
	type StartIssue,
	type StartRefusalCode,
} from "@derive-to/dashboards-core";
export { DashboardDocumentError } from "./dashboard-documents";
export { AccessOptionError } from "./grant";

// Everything checked as the server starts, in one place: a host learns at start what is wrong
// with its options, all at once where it can be, never from a 500 on a request. Every refusal is
// a `StartError` with a code from the registry (`START_REFUSALS`) and each problem at its path.

/**
 * Every connection the model's sources read is given, and each one given as it is (not per
 * request) is a connection, or the server does not start.
 */
function connectionIssues(options: DashOptions): StartIssue[] {
	const missing = [...new Set(Object.values(options.model.sources).map((s) => s.in))]
		.filter((id) => !Object.hasOwn(options.connections, id))
		.map((id) => ({
			path: ["connections", id],
			message: `The model reads "${id}", which \`connections\` does not have. Add it as a key of \`connections\`.`,
		}));
	const wrong = Object.entries(options.connections)
		.filter(([, c]) => typeof c !== "function" && !isSource(c))
		.map(([id]) => ({
			path: ["connections", id],
			message: `\`connections.${id}\` is not a connection. Wrap your DuckDB instance with duckdbConnection(instance), your Postgres client with postgresConnection({ run, transaction }), your own data layer, customSource({ answer, records }), or your own query engine, queryProvider({ answer }).`,
		}));
	const sharing = (options.query?.shareReads ?? []).flatMap((id, at) =>
		Object.hasOwn(options.connections, id) && isCustomSource(options.connections[id])
			? []
			: [
					{
						path: ["query", "shareReads", at],
						message: Object.hasOwn(options.connections, id)
							? `"${id}" must name a custom connection object, not a function or a SQL connection.`
							: `Unknown connection "${id}". Available: ${Object.keys(options.connections).join(", ")}.`,
					},
				],
	);
	return [...missing, ...wrong, ...sharing];
}

/**
 * Two plugins with one id would answer each other's paths, and a plugin named like one of the
 * library's calls would hide it under `api`: refuse to start.
 */
function checkPluginIds(options: DashOptions, taken: readonly string[]): void {
	const ids = (options.plugins ?? []).map((p) => p.id);
	const issues = ids.flatMap((id, at): StartIssue[] => {
		const path = ["plugins", at, "id"];
		if (ids.indexOf(id) !== at)
			return [{ path, message: `Two plugins have the id "${id}"; each plugin has its own.` }];
		return taken.includes(id)
			? [{ path, message: `A plugin's id "${id}" is a name the library uses under \`api\`.` }]
			: [];
	});
	refuseStart("PLUGIN_ID_INVALID", issues);
}

/**
 * Each `itemLinks` template names a source of the model and is one core's link filler reads:
 * it starts with "/" or a scheme, and names only {id} and {key.<column>} of that source's key. A
 * misspelling would otherwise only show as links that never appear: refuse to start.
 */
function itemLinkIssues(options: DashOptions): StartIssue[] {
	return Object.entries(options.itemLinks ?? {}).flatMap(([source, template]) => {
		const path = ["itemLinks", source];
		const def = options.model.sources[source];
		if (def === undefined)
			return [
				{ path, message: `itemLinks names "${source}", which is not a source of the model.` },
			];
		return linkTemplateIssues(template, def.key).map((message) => ({ path, message }));
	});
}

/**
 * Access first: with no way to answer who may do what, nothing else is worth checking. Its
 * problem is refused as `AccessOptionError`, naming the option; access is never open by default.
 */
function refuseAccess(options: { access?: unknown }, issues: readonly StartIssue[]): void {
	const at = issues.find(({ path }) => path[0] === "access");
	if (at === undefined) return;
	const [, part] = at.path;
	if (part === "can" || part === "sensitive" || part === "everyRead")
		throw new AccessOptionError(`access.${part}`, at.message);
	const none = typeof options.access !== "object" || options.access === null;
	throw new AccessOptionError(
		"access",
		none
			? "deriveDashboards needs `access: { can(viewer, verb, resource) }`: it decides who may do what, and there is no default."
			: at.message,
	);
}

/**
 * The options checked as the server starts: every option against the one options schema (a
 * misspelt key named with the one meant, a value of the wrong type, a secret too short to be a
 * key), the model, the connections, the item links and the code dashboards, each widget of a kind
 * a renderer draws.
 */
function checkedOptions(options: DashOptions): {
	dashboards: CheckedDashboard[];
	model: ReturnType<typeof drillModel>;
} {
	const issues = dashOptionIssues(options);
	refuseAccess(options, issues);
	refuseStart("OPTIONS_INVALID", issues);
	refuseStart(
		"MODEL_INVALID",
		validateModel(options.model).map(({ path, message }) => ({
			path: ["model", ...path],
			message,
		})),
	);
	refuseStart("CONNECTIONS_INVALID", connectionIssues(options));
	refuseStart("ITEM_LINK_INVALID", itemLinkIssues(options));
	refuseStart("KIND_INVALID", registeredKindIssues(options.kinds ?? []));
	const model = drillModel(options.model);
	const dashboards = checkedDashboards(options, model);
	refuseStart("WIDGET_KIND_UNKNOWN", widgetKindIssues({ ...options, dashboards }));
	return { dashboards, model };
}

/** The kinds `widgetKinds` names, and those `kinds` defines. */
type KindsOf<O extends DashInput> =
	| (O["widgetKinds"] extends readonly (infer K extends string)[] ? K : never)
	| (O["kinds"] extends readonly { readonly name: infer K extends string }[] ? K : never);

/**
 * Code dashboards typed by the model: a document written in place, or typed with
 * `defineDashboard`, names only the model's sources and members, the kinds there are and its own
 * widgets in its layout. One
 * typed as the wide `Doc` passes here and is checked when the server starts.
 */
type DashboardsFor<O extends DashInput, L = NonNullable<O["dashboards"]>> = {
	readonly [I in keyof L]: L[I] extends { document: infer D }
		? Doc extends D
			? L[I]
			: CodeDashboard<O["model"], KindsOf<O>, keyof D["widgets" & keyof D] & string>
		: L[I];
};

/** A connection for each name the model's sources read (`in`): a misspelt `mian` does not compile. */
type ConnectionsFor<M extends DashOptions["model"], X> = {
	readonly [C in M["sources"][keyof M["sources"]]["in"]]:
		| Connection
		| ((request: Request, at: RequestAt<X>) => Connection);
};

/** An option `DashOptions` does not have: a misspelt `secrt` does not compile. */
type NoOtherOptions<O> = { readonly [K in Exclude<keyof O, keyof DashOptions>]: never };

/** One endpoint by path; a streamed answer is read to its end and comes back as its lines. */
async function callPath(
	byPath: ReadonlyMap<string, (input?: ServerCallInput) => Promise<unknown>>,
	path: string,
	input?: ServerCallInput,
): Promise<unknown> {
	const call = byPath.get(path);
	if (call === undefined)
		throw new HttpError(404, "NOT_FOUND", `There is no endpoint at ${path}. routes lists them.`);
	const output = await call(input);
	if (!isAsyncIterable(output)) return output;
	const lines: unknown[] = [];
	for await (const line of output) lines.push(line);
	return lines;
}

/** The store for the host's own code (`Dash.store`). */
function hostStore(rt: Runtime, request: Request | undefined): DashboardStore {
	if (request === undefined && typeof rt.options.database === "function")
		throw new HttpError(
			400,
			"STORE_REQUIRED",
			"`database` is a function of the request: call store(request) with one.",
		);
	// A store that is not made per request reads nothing of it.
	return storeFor(rt, request ?? new Request("http://store.invalid"));
}

/** What `deriveDashboards` returns: `api` calls every endpoint; `$Infer.Endpoints` types a client. */
export type DashServer<O extends DashInput> = Dash<O, ReturnType<typeof coreEndpoints>>;

/**
 * Embedded dashboards for your product. Pass the model, how to read the viewer, who may see
 * what, and the connections the model reads; mount the returned handler. An option it does
 * not have, a secret too short to be a key, or a dashboard that does not fit the model is
 * refused, at compile time where the type can say it and when the server starts. Everything it
 * returns is typed from the options: `$Infer.Member` and `$Infer.Query` from the model,
 * `$ERROR_CODES` from the plugins, and `api`: every endpoint, the library's by name and each
 * plugin's under its id, as a server-side call.
 */
export function deriveDashboards<
	const O extends DashInput,
	// Inferred from `context` alone, so each callback's `context` is typed before the rest of O.
	C extends NonNullable<DashOptions["context"]> | undefined = undefined,
>(
	options: O & {
		context?: C;
		plugins?: UniqueIds<O["plugins"]>;
		/** Typed from the model: with tenant keys, the viewer must carry a value for each. */
		viewer: (request: Request) => Awaitable<ViewerFor<O["model"]> | null>;
		connections: ConnectionsFor<O["model"], ContextOf<{ context: C }>>;
		database?:
			| DashAdapter
			| ((request: Request, at: RequestAt<ContextOf<{ context: C }>>) => DashAdapter);
		/** Typed from the model: a template per source, and no source the model lacks. */
		itemLinks?: ItemLinksFor<O["model"], O["itemLinks"]>;
		/** Typed from the model: each document's sources, members and widget kinds. */
		dashboards?: DashboardsFor<O>;
		/** Typed from the host's context: each callback's `context` is what `resolve` returns. */
		compose?: Omit<CompositionPolicy, "required"> & {
			required?: (ctx: ComposeCtx<ContextOf<{ context: C }>>) => readonly RequiredEntry[];
		};
		hosted?: HostedDashboards<ContextOf<{ context: C }>>;
		resolveDocument?: (
			document: Doc,
			at: { request: Request; viewer: Viewer; context: ContextOf<{ context: C }> },
		) => Awaitable<Doc>;
		access: {
			can: CanFn<ContextOf<{ context: C }>>;
			sensitive?: (
				viewer: Viewer,
				member: string,
				at?: { request: Request; context: ContextOf<{ context: C }> },
			) => boolean;
			everyRead?: boolean;
		};
		time?: Omit<NonNullable<DashOptions["time"]>, "weekStart"> & {
			weekStart?:
				| WeekStart
				| ((at: { request?: Request; context: ContextOf<{ context: C }> }) => WeekStart);
		};
	} & NoOtherOptions<O>,
): DashServer<O> {
	const { dashboards, model } = checkedOptions(options);
	const rt = {
		options,
		dashboards,
		kinds: kindsWith(options.kinds),
		cache: createCache(options),
		cursorKey: cursorKey(options.secret),
		macKey: macKey(options.secret),
		drillModel: model,
		warned: { secret: false },
	};
	warnSecretAtStart(rt);
	const library = coreEndpoints(rt);
	checkPluginIds(options, ["cache", ...Object.keys(library)]);
	const plugins: readonly DashPlugin[] = options.plugins ?? [];
	const invalidate = async (a: {
		tenant: Record<string, string>;
		sources?: readonly SourceName[];
	}) => {
		await rt.cache?.invalidate(a.tenant, a.sources);
	};
	const calls = (record: Record<string, DashEndpoint>) =>
		Object.fromEntries(Object.entries(record).map(([name, e]) => [name, serverCall(rt, e)]));
	const core = calls(library);
	const endpoints = Object.fromEntries(plugins.map((p) => [p.id, calls(p.endpoints ?? {})]));
	const all = [library, ...plugins.map((p) => p.endpoints ?? {})].flatMap((r) => Object.values(r));
	const byPath = new Map(all.map((e) => [e.path, serverCall(rt, e)]));
	const codes: Record<string, unknown> = { ...BASE_ERROR_CODES };
	for (const p of plugins) Object.assign(codes, p.$ERROR_CODES);
	// Built from the same plugin tuple the types read; `$Infer` carries types only.
	/* oxlint-disable typescript/no-unsafe-type-assertion */
	return {
		handler: createHandler(rt),
		store: (request) => hostStore(rt, request),
		api: { cache: { invalidate }, ...core, ...endpoints } as DashServer<O>["api"],
		$ERROR_CODES: codes as DashServer<O>["$ERROR_CODES"],
		call: (path, input) => callPath(byPath, path, input),
		routes: all.map((e) => ({ path: e.path, method: e.method })),
		$Infer: {} as DashServer<O>["$Infer"],
		options,
	};
	/* oxlint-enable typescript/no-unsafe-type-assertion */
}

export { defineContext } from "@derive-to/dashboards-core";
export { type CustomSourceOptions, customSource } from "./custom-source";
export { type DuckDBConnectionOptions, duckdbConnection } from "./duckdb/connection";
export type { DuckClient, DuckInstance } from "./duckdb/driver";
export { HttpError } from "./http";
export { nodePostgres, type PgPool, type PgQueryable } from "./node-postgres";
export { type NotesOptions, notes } from "./notes/plugin";
export {
	memoryNotes,
	type NoteConflict,
	type NoteScope,
	type NoteStore,
	type NoteWrite,
} from "./notes/store";
export { perRequest } from "./per-request";
export {
	type PostgresConnectionOptions,
	postgresConnection,
	type RunSql,
} from "./postgres-connection";
export { type PostgresStoreOptions, postgresStore, type RunRows } from "./postgres-store";
export { type QueryProviderOptions, queryProvider } from "./query-provider";
export { refuseContext } from "./scope";
export { memoryStorage } from "./storage";
export {
	createTables,
	type SchemaDiff,
	SchemaMismatchError,
	schemaDiff,
} from "./store/create-tables";
export { runOn } from "./store/mirror";
