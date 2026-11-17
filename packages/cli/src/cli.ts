import { parseArgs } from "node:util";
import { createTables, schemaDiff } from "derive-dashboards";
import { checkModel } from "./check";
import { type CliConfig, configFor } from "./config";
import { checkHost } from "./conformance";
import { doctor } from "./doctor";
import { type InitFlags, init, writeNew } from "./init";
import type { Io } from "./io";
import { KIT_COMMANDS } from "./kit";
import {
	type GenerateDialect,
	renderDrizzle,
	renderKysely,
	renderSql,
	renderStatements,
} from "./render";

export type { Io } from "./io";

const USAGE = `Usage: derive-dashboards <command> [options]

  scan [--json]
      What the app is built on (framework, auth, ORM, database) and, with a config, how its
      data splits into tenants; then the steps left to add dashboards, in order.
  init [--tenant auto|org=org_id] [--only a,b] [--exclude a,b] [--out dashboards.model.ts] [--force]
      Propose a model from the database's tables and foreign keys. --tenant auto takes the
      tenant scan is sure of, or lists the candidates and stops. --only and --exclude pick
      tables; the sign-in library's own tables are always left out, and secrets hidden.
  init --from dbt|cube <path> [--tenant org=org_id] [--out file] [--force]
      Import a model from dbt's semantic layer (target/semantic_manifest.json, or the project
      folder) or Cube's YAML data model (a file or folder); exact storage from the config's
      connection when there is one, then checked against it.
  doctor
      Look over the setup and say what is missing, each with its fix: the config, model,
      connection and store tables, DASHBOARDS_SECRET, the React peers and the shadcn base.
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
  add dashboards [--sources a,b] [--out dashboards.starters.ts] [--force]
      Write starter dashboards from the config's model, one per source: those --sources names
      (the tables the product is about), else three it picks. Totals, a weekly trend,
      breakdowns by fields with few values, and the top related rows. Each tile is run once.
  verify
      Read the app's data as two real tenants and one with no rows, through the library, and
      compare every source with a count written by hand. Read-only; exit 1 on any leak.
  add filter-bar [--cwd <folder>] [--overwrite] [--dry-run]
      Copy the filter bar into a shadcn app as your own code (dashboards already draw the
      built-in one). Prints the one line left to change. --overwrite replaces your copy.

  --config <file>   defaults to derive-dashboards.config.ts
  -h, --help        this text`;

type Flags = InitFlags & {
	help?: boolean;
	config?: string;
	orm?: string;
	dialect?: string;
	diff?: boolean;
	conformance?: string;
	"dry-run"?: boolean;
	cwd?: string;
	overwrite?: boolean;
	json?: boolean;
	sources?: string;
	only?: string;
	exclude?: string;
};

/** The schema file for a host's own tool. */
function generated(orm: string | undefined, dialect: GenerateDialect): string {
	if (orm === "drizzle") return renderDrizzle(dialect);
	if (orm === "sql") return renderSql(dialect);
	if (orm === "kysely") return renderKysely();
	throw new Error("generate needs --orm drizzle, sql or kysely.");
}

function need<T>(value: T | undefined, what: string): T {
	if (value === undefined)
		throw new Error(
			`The config has no ${what}. Add \`${what}\` to defineConfig in derive-dashboards.config.ts${what === "model" ? " (`derive-dashboards init` writes one)" : ""}.`,
		);
	return value;
}

const COMMANDS: Record<string, (config: CliConfig, flags: Flags, io: Io) => Promise<number>> = {
	init,
	...KIT_COMMANDS,
	doctor: (_config, flags, io) => doctor(io, flags),
	check(config, flags, io) {
		if (flags.conformance !== undefined) return checkHost(io, flags.conformance);
		return checkModel(config, need(config.model, "model"), io);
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

const OPTIONS = {
	config: { type: "string" },
	tenant: { type: "string", multiple: true },
	only: { type: "string" },
	sources: { type: "string" },
	exclude: { type: "string" },
	out: { type: "string" },
	force: { type: "boolean" },
	from: { type: "string" },
	orm: { type: "string" },
	dialect: { type: "string" },
	diff: { type: "boolean" },
	conformance: { type: "string" },
	"dry-run": { type: "boolean" },
	cwd: { type: "string" },
	overwrite: { type: "boolean" },
	json: { type: "boolean" },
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
	const { positionals } = parsed;
	const values: Flags = { ...parsed.values, args: positionals.slice(1) };
	const command = COMMANDS[positionals[0] ?? ""];
	if (command === undefined) {
		io.err(`Unknown command "${positionals[0]}".\n\n${USAGE}`);
		return 2;
	}
	let config: CliConfig = {};
	try {
		config = given ?? (await configFor(positionals[0], values, io.cwd, positionals[1]));
		return await command(config, values, io);
	} catch (error) {
		io.err(error instanceof Error ? error.message : String(error));
		return 2;
	} finally {
		await config.close?.();
	}
}
