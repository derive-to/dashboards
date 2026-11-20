import {
	type Awaitable,
	BASE_ERROR_CODES,
	type CodeDashboard,
	type Dash,
	type DashEndpoint,
	type DashOptions,
	type DashPlugin,
	type Doc,
	dashOptionProblems,
	defineModel,
	type ItemLinksFor,
	linkTemplateIssues,
	type ServerCallInput,
	type SourceName,
	type UniqueIds,
	type ViewerFor,
	widgetKindProblems,
} from "@derive-to/dashboards-core";
import { drillModel } from "@derive-to/dashboards-core/engine";
import { createCache } from "./cache";
import { cursorKey, macKey } from "./cursor-seal";
import { checkedDashboards } from "./dashboard-documents";
import { warnSecretAtStart } from "./drill-secret";
import { coreEndpoints } from "./endpoints/index";
import { createHandler, serverCall } from "./handler";
import { HttpError, isAsyncIterable } from "./http";
import { isSource } from "./reading";

export { defineDashboard } from "@derive-to/dashboards-core";
export { DashboardDocumentError } from "./dashboard-documents";
export { AccessOptionError } from "./grant";

/**
 * Every connection the model's sources read is given, and each one given as it is (not per
 * request) is a connection, or the server does not start.
 */
function checkConnections(options: DashOptions): void {
	const missing = [...new Set(Object.values(options.model.sources).map((s) => s.in))].filter(
		(id) => !Object.hasOwn(options.connections, id),
	);
	if (missing.length > 0)
		throw new Error(
			`The model reads ${missing.map((m) => `"${m}"`).join(", ")}, which \`connections\` does not have. Add each as a key of \`connections\`.`,
		);
	const wrong = Object.entries(options.connections).find(
		([, c]) => typeof c !== "function" && !isSource(c),
	);
	if (wrong !== undefined)
		throw new Error(
			`\`connections.${wrong[0]}\` is not a connection. Wrap your database client, postgresConnection({ run, transaction }), or your own data layer, customSource({ answer, records }).`,
		);
}

/**
 * Two plugins with one id would answer each other's paths, and a plugin named like one of the
 * library's calls would hide it under `api`: refuse to start.
 */
function checkPluginIds(options: DashOptions, taken: readonly string[]): void {
	const ids = (options.plugins ?? []).map((p) => p.id);
	const twice = ids.find((id, i) => ids.indexOf(id) !== i);
	if (twice !== undefined) throw new Error(`Two plugins have the id "${twice}".`);
	const clash = ids.find((id) => taken.includes(id));
	if (clash !== undefined)
		throw new Error(`A plugin's id "${clash}" is a name the library uses under \`api\`.`);
}

/**
 * Each `itemLinks` template names a source of the model and is one core's link filler reads:
 * it starts with "/" or a scheme, and names only {id} and {key.<column>} of that source's key. A
 * misspelling would otherwise only show as links that never appear: refuse to start.
 */
function checkItemLinks(options: DashOptions): void {
	for (const [source, template] of Object.entries(options.itemLinks ?? {})) {
		const def = options.model.sources[source];
		if (def === undefined)
			throw new Error(`itemLinks names "${source}", which is not a source of the model.`);
		const [problem] = linkTemplateIssues(template, def.key);
		if (problem !== undefined) throw new Error(`itemLinks.${source} ${problem}`);
	}
}

/** Start-up problems found together, one per line, or the server starts. */
function refuseProblems(problems: readonly string[]): void {
	if (problems.length > 0) throw new Error(problems.join("\n"));
}

/**
 * The options checked as the server starts: every key one `DashOptions` has (a misspelt one
 * named with the one meant), the secret long enough to be a key, the model, the connections,
 * the item links and the code dashboards, each widget of a kind a renderer draws.
 */
function checkedOptions(options: DashOptions) {
	refuseProblems(dashOptionProblems(options));
	defineModel(options.model);
	checkConnections(options);
	checkItemLinks(options);
	const model = drillModel(options.model);
	const checked = { ...options, dashboards: checkedDashboards(options, model) };
	refuseProblems(widgetKindProblems(checked));
	return { checked, model };
}

/** The kinds `widgetKinds` names. */
type KindsOf<O extends DashOptions> = O["widgetKinds"] extends readonly (infer K extends string)[]
	? K
	: never;

/**
 * Code dashboards typed by the model: a document written in place, or typed with
 * `defineDashboard`, names only the model's sources and members and the kinds there are. One
 * typed as the wide `Doc` passes here and is checked when the server starts.
 */
type DashboardsFor<O extends DashOptions, L = NonNullable<O["dashboards"]>> = {
	readonly [I in keyof L]: L[I] extends { document: infer D }
		? Doc extends D
			? L[I]
			: CodeDashboard<O["model"], KindsOf<O>>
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
