import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { checkCatalog, describeQueries, type Issue, validateModel } from "@derive-dashboards/core";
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

  init --tenant org=org_id [--out dashboards.model.ts] [--force]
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

  --config <file>   defaults to derive-dashboards.config.ts`;

type Flags = {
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

function need<T>(value: T | undefined, what: string): T {
	if (value === undefined) throw new Error(`The config has no ${what}.`);
	return value;
}

function tenantOf(pairs: readonly string[]): Record<string, string> {
	if (pairs.length === 0)
		throw new Error("init needs --tenant key=column, for example --tenant org=org_id.");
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
		const schema = await need(config.connection, "connection").introspect();
		const { model, notes } = proposeModel(schema, tenantOf(flags.tenant ?? []));
		await writeNew(
			io,
			flags.out ?? "dashboards.model.ts",
			renderModel(model, notes),
			flags.force === true,
		);
		const sources = Object.keys(model.sources);
		io.out(`Proposed ${sources.length} sources: ${sources.join(", ")}.`);
		for (const note of notes) io.out(`  confirm: ${note}`);
		return 0;
	},
	async check(config, flags, io) {
		if (flags.conformance !== undefined) return checkHost(io, flags.conformance);
		const model = need(config.model, "model");
		const connection = need(config.connection, "connection");
		// A source's own sql is described by the connection, then checked like a table.
		const described = await describeQueries(model, connection, await connection.introspect());
		const issues = [
			...validateModel(model),
			...described.issues,
			...checkCatalog(model, described.schema),
		];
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

/** Runs one command; the exit code is 0 on success, 1 when a check finds problems, 2 on a usage or setup error. */
export async function run(argv: readonly string[], io: Io, given?: CliConfig): Promise<number> {
	const { positionals, values } = parseArgs({
		args: [...argv],
		allowPositionals: true,
		options: {
			config: { type: "string" },
			tenant: { type: "string", multiple: true },
			out: { type: "string" },
			force: { type: "boolean" },
			orm: { type: "string" },
			dialect: { type: "string" },
			diff: { type: "boolean" },
			conformance: { type: "string" },
		},
	});
	const command = COMMANDS[positionals[0] ?? ""];
	if (command === undefined) {
		io.err(USAGE);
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
