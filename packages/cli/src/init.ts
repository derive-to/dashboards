import { existsSync, promises as fs } from "node:fs";
import { dirname, resolve } from "node:path";
import {
	type DbSchema,
	type IntrospectingConnection,
	type Model,
	validateModel,
} from "@derive-to/dashboards-core";
import { checkModel, describeIssue, introspects } from "./check";
import type { CliConfig } from "./config";
import { describeTenant, detect } from "./detect";
import { buildModel, catalogOf, readImport } from "./import/index";
import type { Io } from "./io";
import { chooseTables, proposeFor, type TableChoice } from "./propose-polish";
import { renderModel } from "./render";

export type InitFlags = {
	tenant?: string[];
	/** Comma lists of tables: read only these, or leave these out. */
	only?: string;
	exclude?: string;
	out?: string;
	force?: boolean;
	from?: string;
	args?: string[];
};

/** The tenant keys and their columns; none for an app of one tenant. */
function tenantOf(pairs: readonly string[]): Record<string, string> {
	return Object.fromEntries(
		pairs.map((pair) => {
			if (pair === "auto")
				throw new Error(
					"--tenant auto reads the database's tables and foreign keys; with --from, name the tenant: --tenant org=org_id.",
				);
			const [key, column] = pair.split("=");
			if (key === undefined || column === undefined || key === "" || column === "")
				throw new Error(`"${pair}" is not key=column.`);
			return [key, column];
		}),
	);
}

export async function writeNew(io: Io, file: string, text: string, force: boolean): Promise<void> {
	const path = resolve(io.cwd, file);
	if (existsSync(path) && !force) throw new Error(`${file} exists. Pass --force to overwrite it.`);
	// Its folder is made if missing, so `--out db/dashboards.ts` works in a fresh app.
	await fs.mkdir(dirname(path), { recursive: true });
	await fs.writeFile(path, text);
	io.out(`Wrote ${file}.`);
}

/** The config's one connection `init` reads: `connection`, else the only introspectable one. */
function connectionOf(config: CliConfig): IntrospectingConnection | undefined {
	return config.connection ?? Object.values(config.connections ?? {}).find((c) => introspects(c));
}

function summary(model: Model, notes: readonly string[], verb: string, io: Io) {
	const sources = Object.keys(model.sources);
	io.out(
		`${verb} ${sources.length} ${sources.length === 1 ? "source" : "sources"}: ${sources.join(", ")}.`,
	);
	for (const note of notes) io.out(`  confirm: ${note}`);
}

/**
 * Imports dbt's or Cube's definitions as a model: exact storage from the config's connection
 * when it has one, validated before it is written, and checked against the database after.
 */
async function importModel(config: CliConfig, flags: InitFlags, from: string, io: Io) {
	const connection = connectionOf(config);
	const path = flags.args?.[0];
	const imported = await readImport(from, path, io.cwd);
	const tenant = tenantOf(flags.tenant ?? []);
	const schema =
		connection === undefined
			? undefined
			: await catalogOf(connection, imported, Object.values(tenant));
	const { model, notes } = buildModel(imported, schema, tenant);
	const issues = validateModel(model);
	if (issues.length > 0) {
		for (const note of notes) io.out(`  confirm: ${note}`);
		for (const issue of issues) io.err(describeIssue(issue));
		io.err("The imported model is not valid, so nothing is written.");
		return 1;
	}
	const origin = `Imported by \`derive-dashboards init --from ${from}\` from ${path ?? ""}.`;
	await writeModel(io, flags, renderModel(model, notes, origin));
	summary(model, notes, "Imported", io);
	return connection === undefined ? 0 : checkModel(config, model, io);
}

const list = (value: string | undefined) =>
	value === undefined
		? undefined
		: value
				.split(",")
				.map((t) => t.trim())
				.filter((t) => t !== "");

/** The tables `--only` and `--exclude` name. */
function choiceOf(flags: InitFlags): TableChoice {
	const only = list(flags.only);
	const exclude = list(flags.exclude);
	return { ...(only === undefined ? {} : { only }), ...(exclude === undefined ? {} : { exclude }) };
}

/** `init`: a model proposed from the database's tables, or imported `--from` dbt or Cube. */
export async function init(config: CliConfig, flags: InitFlags, io: Io): Promise<number> {
	if (flags.from !== undefined) return importModel(config, flags, flags.from, io);
	const connection = connectionOf(config);
	if (connection === undefined)
		throw new Error(
			"The config has no connection. Add `connection` to defineConfig in derive-dashboards.config.ts.",
		);
	const schema = chooseTables(await connection.introspect(), choiceOf(flags), []);
	const tenant =
		flags.tenant?.includes("auto") === true ? autoTenant(schema, io) : tenantOf(flags.tenant ?? []);
	if (tenant === undefined) return 2;
	const { model, notes } = proposeFor(schema, tenant, choiceOf(flags));
	await writeModel(io, flags, renderModel(model, notes));
	summary(model, notes, "Proposed", io);
	return 0;
}

/**
 * `--tenant auto`: the tenant `detect` is sure of, said aloud, else undefined with every
 * candidate listed for a person to pick (exit 2). An app with no candidate is one tenant.
 */
function autoTenant(schema: DbSchema, io: Io): Record<string, string> | undefined {
	const found = detect(schema);
	if ("candidate" in found.pick) {
		const t = found.pick.candidate;
		io.out(
			`Tenant: ${t.table}, by ${t.column} (ties ${String(t.ties)} of ${String(t.of)} tables).`,
		);
		return { [t.key]: t.column };
	}
	if (found.tenants.length === 0) {
		io.out(`Tenant: none. ${found.pick.none}`);
		return {};
	}
	io.err(`Cannot pick the tenant: ${found.pick.none}\nRun init again with one of:`);
	for (const t of found.tenants) io.err(`  ${describeTenant(t)}`);
	return undefined;
}

/** The model module, at `--out` (dashboards.model.ts by default), never over one without `--force`. */
function writeModel(io: Io, flags: InitFlags, text: string): Promise<void> {
	return writeNew(io, flags.out ?? "dashboards.model.ts", text, flags.force === true);
}
