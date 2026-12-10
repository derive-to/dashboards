import {
	checkCatalog,
	describeQueries,
	type IntrospectingConnection,
	type Issue,
	type Model,
	recordDimensions,
	validateModel,
} from "@derive-to/dashboards-core";
import { FOLD_FUNCTION } from "@derive-to/dashboards-core/engine";
import type { CliConfig } from "./config";
import type { Io } from "./io";

export const introspects = (c: object): c is IntrospectingConnection => "introspect" in c;

/**
 * What a connection of the config is: one `check` reads the catalog of, or a custom source it
 * leaves to `--conformance`. Anything else (a raw pool, a function) is refused by name.
 */
function connectionOf(id: string, found: object): IntrospectingConnection | undefined {
	if (introspects(found)) return found;
	if ("kind" in found && found.kind === "custom") return undefined;
	throw new Error(
		`The config's connection "${id}" is neither a connection (duckdbConnection(instance), nodePostgres(pool).connection, postgresConnection(...)) nor a customSource(...).`,
	);
}

/**
 * The model's sources by the connection they read, each as a model of its own: every source
 * reads the one `connection` when the config gives that; with `connections`, each its own.
 */
function byConnection(config: CliConfig, model: Model) {
	const ids = [...new Set(Object.values(model.sources).map((s) => s.in))];
	return ids.map((id) => {
		const found = config.connections?.[id] ?? config.connection;
		if (found === undefined) throw new Error(`The config has no connection "${id}".`);
		const sources = Object.entries(model.sources).filter(([, s]) => s.in === id);
		return {
			sources: sources.map(([name]) => name),
			model: { ...model, sources: Object.fromEntries(sources) },
			connection: connectionOf(id, found),
		};
	});
}

/** One connection's sources against its database: a source's own sql described, then checked like a table. */
async function partIssues(part: ReturnType<typeof byConnection>[number]): Promise<Issue[]> {
	if (part.connection === undefined) return [];
	const described = await describeQueries(
		part.model,
		part.connection,
		await part.connection.introspect(),
	);
	return [
		...described.issues,
		...checkCatalog(part.model, described.schema),
		...(await foldIssues(part.model, part.connection)),
	];
}

/** Every dimension that compares without case, by its path in the model. */
const caseless = (model: Model) =>
	Object.entries(model.sources).flatMap(([source, def]) =>
		Object.entries(def.dimensions).flatMap(([name, d]) =>
			d.kind === "string" && d.collation === "ci" ? [["sources", source, "dimensions", name]] : [],
		),
	);

/**
 * A dimension that compares without case runs the library's fold function in the database;
 * without it every query on that source fails. The database is asked whether it has it.
 */
async function foldIssues(model: Model, connection: IntrospectingConnection): Promise<Issue[]> {
	const paths = caseless(model);
	if (paths.length === 0 || connection.dialect.id !== "postgres") return [];
	const options = {
		signal: new AbortController().signal,
		deadline: Date.now() + 30_000,
		maxRows: 1,
	};
	const { value } = await connection.session(options, (s) =>
		s.run({ text: "SELECT 1 FROM pg_proc WHERE proname = $1", params: [FOLD_FUNCTION] }),
	);
	if (value.rows.length > 0) return [];
	return paths.map((path) => ({
		code: "FOLD_FUNCTION_MISSING",
		path,
		message: `It compares without case ("ci"), which needs ${FOLD_FUNCTION} in the database: run foldFunctionSql() from derive-dashboards/core/engine once (a migration), or make it "binary".`,
	}));
}

/**
 * The columns a drill's Items list shows for each source: the model's `records.columns`, or the
 * default the library picks (the key, then up to four shown fields), so a host sees it before a user does.
 */
function itemsColumns(model: Model): string[] {
	return Object.entries(model.sources).map(([name, def]) => {
		const columns = recordDimensions(model, name);
		const from = def.records?.columns === undefined ? "default" : "records.columns";
		return `  ${name}: ${columns.length === 0 ? "(none)" : columns.join(", ")} (${from})`;
	});
}

export const describeIssue = (i: Issue) => `  ${i.code}  ${i.path.join(".")}: ${i.message}`;

/**
 * Proves a model against the config's databases and prints every problem: the exit code is 0
 * when it matches, 1 when it does not.
 */
export async function checkModel(config: CliConfig, model: Model, io: Io): Promise<number> {
	const parts = byConnection(config, model);
	for (const part of parts)
		if (part.connection === undefined)
			io.out(
				`${part.sources.join(", ")}: read through a custom source; check it with --conformance.`,
			);
	const checked = await Promise.all(parts.map((part) => partIssues(part)));
	const issues = [...validateModel(model), ...checked.flat()];
	for (const issue of issues) io.err(describeIssue(issue));
	io.out("Items columns:");
	for (const line of itemsColumns(model)) io.out(line);
	io.out(issues.length === 0 ? "The model matches the database." : `${issues.length} problems.`);
	return issues.length === 0 ? 0 : 1;
}
