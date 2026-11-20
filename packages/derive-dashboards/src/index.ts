import {
	type Awaitable,
	BASE_ERROR_CODES,
	type CodeDashboard,
	type Dash,
	type DashEndpoint,
	type DashOptions,
	type DashPlugin,
	type Doc,
	type ItemLinksFor,
	type ServerCallInput,
	type SourceName,
	type UniqueIds,
	type ViewerFor,
} from "@derive-to/dashboards-core";
import { createCache } from "./cache";
import { cursorKey, macKey } from "./cursor-seal";
import { warnSecretAtStart } from "./drill-secret";
import { coreEndpoints } from "./endpoints/index";
import { createHandler, serverCall } from "./handler";
import { HttpError, isAsyncIterable } from "./http";
import { checkedOptions, checkPluginIds } from "./start-checks";

export {
	defineDashboard,
	START_REFUSALS,
	StartError,
	type StartIssue,
	type StartRefusalCode,
} from "@derive-to/dashboards-core";
export { DashboardDocumentError } from "./dashboard-documents";
export { AccessOptionError } from "./grant";

/** The kinds `widgetKinds` names. */
type KindsOf<O extends DashOptions> = O["widgetKinds"] extends readonly (infer K extends string)[]
	? K
	: never;

/**
 * Code dashboards typed by the model: a document written in place, or typed with
 * `defineDashboard`, names only the model's sources and members, the kinds there are and its own
 * widgets in its layout. One
 * typed as the wide `Doc` passes here and is checked when the server starts.
 */
type DashboardsFor<O extends DashOptions, L = NonNullable<O["dashboards"]>> = {
	readonly [I in keyof L]: L[I] extends { document: infer D }
		? Doc extends D
			? L[I]
			: CodeDashboard<O["model"], KindsOf<O>, keyof D["widgets" & keyof D] & string>
		: L[I];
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

/** What `deriveDashboards` returns: `api` calls every endpoint; `$Infer.Endpoints` types a client. */
export type DashServer<O extends DashOptions> = Dash<O, ReturnType<typeof coreEndpoints>>;

/**
 * Embedded dashboards for your product. Pass the model, how to read the viewer, who may see
 * what, and the connections the model reads; mount the returned handler. An option it does
 * not have, a secret too short to be a key, or a dashboard that does not fit the model is
 * refused, at compile time where the type can say it and when the server starts. Everything it
 * returns is typed from the options: `$Infer.Member` and `$Infer.Query` from the model,
 * `$ERROR_CODES` from the plugins, and `api`: every endpoint, the library's by name and each
 * plugin's under its id, as a server-side call.
 */
export function deriveDashboards<const O extends DashOptions>(
	options: O & {
		plugins?: UniqueIds<O["plugins"]>;
		/** Typed from the model: with tenant keys, the viewer must carry a value for each. */
		viewer: (request: Request) => Awaitable<ViewerFor<O["model"]> | null>;
		/** Typed from the model: a template per source, and no source the model lacks. */
		itemLinks?: ItemLinksFor<O["model"], O["itemLinks"]>;
		/** Typed from the model: each document's sources, members and widget kinds. */
		dashboards?: DashboardsFor<O>;
	} & NoOtherOptions<O>,
): DashServer<O> {
	const { checked, model } = checkedOptions(options);
	const rt = {
		options: checked,
		cache: createCache(checked),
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
		api: { cache: { invalidate }, ...core, ...endpoints } as DashServer<O>["api"],
		$ERROR_CODES: codes as DashServer<O>["$ERROR_CODES"],
		call: (path, input) => callPath(byPath, path, input),
		routes: all.map((e) => ({ path: e.path, method: e.method })),
		$Infer: {} as DashServer<O>["$Infer"],
		options,
	};
	/* oxlint-enable typescript/no-unsafe-type-assertion */
}

export { type CustomSourceOptions, customSource } from "./custom-source";
export { HttpError } from "./http";
export { nodePostgres, type PgPool, type PgQueryable } from "./node-postgres";
export {
	type PostgresConnectionOptions,
	postgresConnection,
	type RunSql,
} from "./postgres-connection";
export { type PostgresStoreOptions, postgresStore, type RunRows } from "./postgres-store";
export { memoryStorage } from "./storage";
export {
	createTables,
	type SchemaDiff,
	SchemaMismatchError,
	schemaDiff,
} from "./store/create-tables";
