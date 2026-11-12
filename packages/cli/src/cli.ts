import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { checkCatalog, type Issue, validateModel } from "@derive-dashboards/core";
import { migrate } from "derive-dashboards";
import { type CliConfig, loadConfig } from "./config";
import { proposeModel } from "./propose";
import {
	type GenerateDialect,
	renderDrizzle,
	renderKysely,
	renderModel,
	renderSql,
} from "./render";

export type Io = { cwd: string; out: (line: string) => void; err: (line: string) => void };

const USAGE = `Usage: derive-dashboards <command> [options]

  init --tenant org=org_id [--out dashboards.model.ts] [--force]
      Propose a model from the database's tables and foreign keys.
  check
      Prove the config's model against the database: tables, columns, keys, types.
  migrate
      Create or update the library's own tables (dd_*), under a lock.
  generate --orm drizzle|sql|kysely [--dialect postgres|sqlite] --out <file>
      Write the library's tables for your own migration tool (drizzle-kit, SQL files).

  --config <file>   defaults to derive-dashboards.config.ts`;

type Flags = {
	config?: string;
	tenant?: string[];
	out?: string;
	force?: boolean;
	orm?: string;
	dialect?: string;
};

/** The schema file for a host's own migration tool. */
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
		const schema = await need(config.source, "source").introspect();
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
	async check(config, _flags, io) {
		const model = need(config.model, "model");
		const issues = [
			...validateModel(model),
			...checkCatalog(model, await need(config.source, "source").introspect()),
		];
		for (const issue of issues) io.err(describe(issue));
		io.out(issues.length === 0 ? "The model matches the database." : `${issues.length} problems.`);
		return issues.length === 0 ? 0 : 1;
	},
	async migrate(config, _flags, io) {
		const report = await migrate(need(config.database, "database"), {
			by: "derive-dashboards migrate",
		});
		io.out(report.applied.length === 0 ? "Up to date." : `Applied ${report.applied.join(", ")}.`);
		return 0;
	},
	async generate(_config, flags, io) {
		const dialect = flags.dialect ?? "postgres";
		if (dialect !== "postgres" && dialect !== "sqlite")
			throw new Error("--dialect is postgres or sqlite.");
		await writeNew(io, need(flags.out, "--out"), generated(flags.orm, dialect), true);
		return 0;
	},
};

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
			given ?? (positionals[0] === "generate" ? {} : await loadConfig(io.cwd, values.config));
		return await command(config, values, io);
	} catch (error) {
		io.err(error instanceof Error ? error.message : String(error));
		return 2;
	} finally {
		await config.close?.();
	}
}
