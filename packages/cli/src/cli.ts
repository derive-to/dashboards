import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import {
	checkCatalog,
	describeQueries,
	type IntrospectingConnection,
	type Issue,
	type Model,
	validateModel,
} from "@derive-to/dashboards-core";
import { createTables, schemaDiff } from "derive-dashboards";
import { type CliConfig, loadConfig } from "./config";
import { checkHost } from "./conformance";
import { proposeModel } from "./propose";
import {
	type GenerateDialect,
	renderDrizzle,
	renderKysely,
	renderModel,
	renderSql,
	renderStatements,
} from "./render";

export type Io = { cwd: string; out: (line: string) => void; err: (line: string) => void };

const USAGE = `Usage: derive-dashboards <command> [options]

  init [--tenant org=org_id] [--out dashboards.model.ts] [--force]
      Propose a model from the database's tables and foreign keys.
  check
      Prove the config's model against the database: tables, columns, keys, types.
  check --conformance <module>
      Run the conformance kit against a custom data layer: the module exports \`source\`
      (customSource({ answer, records })) and \`load(dataset)\`, which fills its store.
  create-tables
      Make the library's own tables (dd_*) in the config's database; safe to run again.
  generate --orm drizzle|sql|kysely [--dialect postgres|sqlite] --out <file>
      Write the library's tables for your own tool (drizzle-kit, SQL files).
  generate --orm sql --diff --out <file>
      Write only what the config's database lacks: new tables, columns, keys, indexes.

  --config <file>   defaults to derive-dashboards.config.ts
  -h, --help        this text`;

type Flags = {
	help?: boolean;
	config?: string;
	tenant?: string[];
	out?: string;
	force?: boolean;
	orm?: string;
	dialect?: string;
	diff?: boolean;
	conformance?: string;
};

/** The schema file for a host's own tool. */
function generated(orm: string | undefined, dialect: GenerateDialect): string {
	if (orm === "drizzle") return renderDrizzle(dialect);
	if (orm === "sql") return renderSql(dialect);
	if (orm === "kysely") return renderKysely();
	throw new Error("generate needs --orm drizzle, sql or kysely.");
}

const introspects = (c: object): c is IntrospectingConnection => "introspect" in c;

/**
 * What a connection of the config is: one `check` reads the catalog of, or a custom source it
 * leaves to `--conformance`. Anything else (a raw pool, a function) is refused by name.
 */
function connectionOf(id: string, found: object): IntrospectingConnection | undefined {
	if (introspects(found)) return found;
	if ("kind" in found && found.kind === "custom") return undefined;
	throw new Error(
		`The config's connection "${id}" is neither a connection (nodePostgres(pool).connection, postgresConnection(...)) nor a customSource(...).`,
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
	return [...described.issues, ...checkCatalog(part.model, described.schema)];
}

function need<T>(value: T | undefined, what: string): T {
	if (value === undefined)
		throw new Error(
			`The config has no ${what}. Add \`${what}\` to defineConfig in derive-dashboards.config.ts${what === "model" ? " (`derive-dashboards init` writes one)" : ""}.`,
		);
	return value;
}

/** The tenant keys and their columns; none for an app of one tenant. */
function tenantOf(pairs: readonly string[]): Record<string, string> {
	return Object.fromEntries(
		pairs.map((pair) => {
			const [key, column] = pair.split("=");
			if (key === undefined || column === undefined || key === "" || column === "")
				throw new Error(`"${pair}" is not key=column.`);
			return [key, column];
		}),
	);
}

const describe = (i: Issue) => `  ${i.code}  ${i.path.join(".")}: ${i.message}`;

async function writeNew(io: Io, file: string, text: string, force: boolean): Promise<void> {
	const path = resolve(io.cwd, file);
	if (existsSync(path) && !force) throw new Error(`${file} exists. Pass --force to overwrite it.`);
	await writeFile(path, text);
	io.out(`Wrote ${file}.`);
}

const COMMANDS: Record<string, (config: CliConfig, flags: Flags, io: Io) => Promise<number>> = {
	async init(config, flags, io) {
		const only = Object.values(config.connections ?? {}).find((c) => introspects(c));
		const schema = await need(config.connection ?? only, "connection").introspect();
		const { model, notes } = proposeModel(schema, tenantOf(flags.tenant ?? []));
		await writeNew(
			io,
			flags.out ?? "dashboards.model.ts",
			renderModel(model, notes),
			flags.force === true,
		);
		const sources = Object.keys(model.sources);
		io.out(
			`Proposed ${sources.length} ${sources.length === 1 ? "source" : "sources"}: ${sources.join(", ")}.`,
		);
		for (const note of notes) io.out(`  confirm: ${note}`);
		return 0;
	},
	async check(config, flags, io) {
		if (flags.conformance !== undefined) return checkHost(io, flags.conformance);
		const model = need(config.model, "model");
		const parts = byConnection(config, model);
		for (const part of parts)
			if (part.connection === undefined)
				io.out(
					`${part.sources.join(", ")}: read through a custom source; check it with --conformance.`,
				);
		const checked = await Promise.all(parts.map((part) => partIssues(part)));
		const issues = [...validateModel(model), ...checked.flat()];
		for (const issue of issues) io.err(describe(issue));
		io.out(issues.length === 0 ? "The model matches the database." : `${issues.length} problems.`);
		return issues.length === 0 ? 0 : 1;
	},
	async "create-tables"(config, _flags, io) {
		await createTables(need(config.database, "database"));
		io.out("The dd_ tables are there.");
		return 0;
	},
	async generate(config, flags, io) {
		if (flags.diff === true) {
			if (flags.orm !== "sql") throw new Error("--diff writes SQL: use it with --orm sql.");
			const diff = await schemaDiff(need(config.database, "database"));
			const statements = [...diff.tables, ...diff.columns, ...diff.indexes];
			await writeNew(io, need(flags.out, "--out"), renderStatements(statements), true);
			io.out(
				diff.tables.length + diff.columns.length === 0
					? "The database has every table and column; only keys and indexes (IF NOT EXISTS) are written."
					: `Wrote ${diff.tables.length} tables and ${diff.columns.length} columns to add.`,
			);
			return 0;
		}
		const dialect = flags.dialect ?? "postgres";
		if (dialect !== "postgres" && dialect !== "sqlite")
			throw new Error("--dialect is postgres or sqlite.");
		await writeNew(io, need(flags.out, "--out"), generated(flags.orm, dialect), true);
		return 0;
	},
};

/** Whether a command reads the config: every one but generating files and checking a custom source. */
const needsConfig = (command: string | undefined, flags: Flags) =>
	!(command === "generate" && flags.diff !== true) && flags.conformance === undefined;

const OPTIONS = {
	config: { type: "string" },
	tenant: { type: "string", multiple: true },
	out: { type: "string" },
	force: { type: "boolean" },
	orm: { type: "string" },
	dialect: { type: "string" },
	diff: { type: "boolean" },
	conformance: { type: "string" },
	help: { type: "boolean", short: "h" },
} as const;

/** The command line, or an exit code: help prints the usage (0), a flag it does not know says so (2). */
function parsedArgs(argv: readonly string[], io: Io) {
	try {
		const parsed = parseArgs({ args: [...argv], allowPositionals: true, options: OPTIONS });
		if (parsed.values.help === true || parsed.positionals[0] === "help" || argv.length === 0) {
			(argv.length === 0 ? io.err : io.out)(USAGE);
			return argv.length === 0 ? 2 : 0;
		}
		return parsed;
	} catch (error) {
		io.err(`${error instanceof Error ? error.message : String(error)}\n\n${USAGE}`);
		return 2;
	}
}

/** Runs one command; the exit code is 0 on success, 1 when a check finds problems, 2 on a usage or setup error. */
export async function run(argv: readonly string[], io: Io, given?: CliConfig): Promise<number> {
	const parsed = parsedArgs(argv, io);
	if (typeof parsed === "number") return parsed;
	const { positionals, values } = parsed;
	const command = COMMANDS[positionals[0] ?? ""];
	if (command === undefined) {
		io.err(`Unknown command "${positionals[0]}".\n\n${USAGE}`);
		return 2;
	}
	let config: CliConfig = {};
	try {
		config =
			given ?? (needsConfig(positionals[0], values) ? await loadConfig(io.cwd, values.config) : {});
		return await command(config, values, io);
	} catch (error) {
		io.err(error instanceof Error ? error.message : String(error));
		return 2;
	} finally {
		await config.close?.();
	}
}
