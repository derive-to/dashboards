import { parseArgs } from "node:util";
import { createTables, schemaDiff } from "derive-dashboards";
import { addCommand } from "./add";
import { checkModel } from "./check";
import { type CliConfig, configFor } from "./config";
import { checkHost } from "./conformance";
import { doctor } from "./doctor";
import { type InitFlags, init, writeNew } from "./init";
import type { Io } from "./io";
import { type PageFlags, pageCommand } from "./page";
import {
	type GenerateDialect,
	renderDrizzle,
	renderKysely,
	renderSql,
	renderStatements,
} from "./render";

export type { Io } from "./io";

const USAGE = `Usage: derive-dashboards <command> [options]

  init [--tenant org=org_id] [--out dashboards.model.ts] [--force]
      Propose a model from the database's tables and foreign keys.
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
  add filter-bar [--cwd <folder>] [--overwrite] [--dry-run]
      Copy the filter bar into a shadcn app as your own code (dashboards already draw the
      built-in one). Prints the one line left to change. --overwrite replaces your copy.
  page check <file> --endpoint <url> [--header "name: value"]... [--timeout <seconds>] [--json]
      Check a data page's <dd-chart> and <dd-value> questions against a dashboards endpoint
      (its handler's base); runs nothing. DERIVE_DASHBOARDS_ENDPOINT and
      DERIVE_DASHBOARDS_HEADERS (JSON) are read when the flags are absent. A call not answered
      within --timeout seconds (120) is ended; one sent on to another address is refused.
  page fill <file> [-o <out>] --endpoint <url> [--header ...] [--runtime cdn|inline|none]
      [--timeout <seconds>] [--json]
      Check, run every question and write the answers into a copy of the page
      (<name>.filled.html beside it unless -o): never half filled, never over its input.

  --config <file>   defaults to derive-dashboards.config.ts
  -h, --help        this text`;

type Flags = InitFlags &
	PageFlags & {
		help?: boolean;
		config?: string;
		orm?: string;
		dialect?: string;
		diff?: boolean;
		conformance?: string;
		"dry-run"?: boolean;
		cwd?: string;
		overwrite?: boolean;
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
	add: (_config, flags, io) => Promise.resolve(addCommand(flags, io)),
	doctor: (_config, flags, io) => doctor(io, flags),
	page: (_config, flags, io) => pageCommand(flags, io),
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
	out: { type: "string", short: "o" },
	force: { type: "boolean" },
	from: { type: "string" },
	orm: { type: "string" },
	dialect: { type: "string" },
	diff: { type: "boolean" },
	conformance: { type: "string" },
	"dry-run": { type: "boolean" },
	cwd: { type: "string" },
	overwrite: { type: "boolean" },
	endpoint: { type: "string" },
	header: { type: "string", multiple: true },
	runtime: { type: "string" },
	timeout: { type: "string" },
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
		config = given ?? (await configFor(positionals[0], values, io.cwd));
		return await command(config, values, io);
	} catch (error) {
		io.err(error instanceof Error ? error.message : String(error));
		return 2;
	} finally {
		await config.close?.();
	}
}
