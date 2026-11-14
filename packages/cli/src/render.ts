import {
	createTable,
	type Field,
	type Model,
	type StoreDialect,
	TABLES,
	type TableDef,
} from "@derive-to/dashboards-core";

const IDENT = /"([A-Za-z_$][A-Za-z0-9_$]*)":/gu;

/** A value as a TypeScript literal: JSON with plain keys, tab-indented. */
function literal(value: unknown): string {
	return JSON.stringify(value, null, "\t").replaceAll(IDENT, "$1:");
}

const PROPOSED =
	"Proposed by `derive-dashboards init` from the database's own tables and foreign keys.";

/**
 * The model `init` writes: a module a person reads, confirms and edits. `origin` says where it
 * came from: the database, or the dbt or Cube definitions it was imported from.
 */
export function renderModel(model: Model, notes: readonly string[], origin = PROPOSED): string {
	const confirm =
		notes.length === 0
			? ""
			: `\n *\n * Confirm before use:\n${notes.map((n) => ` * - ${n.replaceAll("*/", "* /")}`).join("\n")}`;
	return `import { defineModel } from "@derive-to/dashboards-core";

/**
 * ${origin}
 * Run \`derive-dashboards check\` after any change.${confirm}
 */
export const model = defineModel(${literal(model)});
`;
}

/** The library's tables: one schema, all of it the host's. */
const HOST_TABLES = Object.entries(TABLES);

const HEADER = `// Written by \`derive-dashboards generate\`: the library's one schema, for your own tool.
// A release only adds tables, and columns that are nullable or have a default; regenerate after
// upgrading. For a SQL migration, \`generate --orm sql --diff\` writes only what your database lacks.`;

export type GenerateDialect = StoreDialect;

const DRIZZLE_PG = {
	string: "text",
	integer: "bigint",
	boolean: "boolean",
	json: "jsonb",
	timestamp: "timestamp",
} as const;

function pgColumn(column: string, field: Field): string {
	const name = JSON.stringify(column);
	if (field.type === "integer") return `bigint(${name}, { mode: "number" })`;
	if (field.type === "timestamp")
		return `timestamp(${name}, { withTimezone: true, mode: "string" })`;
	return `${DRIZZLE_PG[field.type]}(${name})`;
}

/** SQLite stores JSON and timestamps as text (ISO 8601 in UTC) and booleans as 0 or 1. */
function sqliteColumn(column: string, field: Field): string {
	const name = JSON.stringify(column);
	if (field.type === "integer") return `integer(${name}, { mode: "number" })`;
	if (field.type === "boolean") return `integer(${name}, { mode: "boolean" })`;
	if (field.type === "json") return `text(${name}, { mode: "json" })`;
	return `text(${name})`;
}

/** The table's keys and indexes, as Drizzle's extra config. */
function drizzleKeys(def: TableDef): string[] {
	const on = (fields: readonly string[]) => fields.map((f) => `t.${f}`).join(", ");
	return [
		`primaryKey({ columns: [${on(def.primaryKey)}] })`,
		...(def.unique ?? []).map(
			(u) =>
				`uniqueIndex(${JSON.stringify(u.name)}).on(${on(u.fields)})${
					u.whereNull === undefined ? "" : `.where(sql\`${JSON.stringify(u.whereNull)} IS NULL\`)`
				}`,
		),
		...(def.indexes ?? []).map((i) => `index(${JSON.stringify(i.name)}).on(${on(i.fields)})`),
	];
}

/**
 * The library's tables as Drizzle tables, with their keys and indexes, for drizzle-kit to
 * migrate like the host's own.
 */
export function renderDrizzle(dialect: GenerateDialect = "postgres"): string {
	const pg = dialect === "postgres";
	const tables = HOST_TABLES.map(([name, def]) => {
		const columns = Object.entries(def.fields).map(([column, field]) => {
			const base = pg ? pgColumn(column, field) : sqliteColumn(column, field);
			const fallback = "default" in field ? `.default(${JSON.stringify(field.default)})` : "";
			return `\t\t${column}: ${base}${"nullable" in field ? "" : ".notNull()"}${fallback},`;
		});
		const keys = drizzleKeys(def).map((k) => `\t\t${k},`);
		const table = pg ? "pgTable" : "sqliteTable";
		return `export const ${name} = ${table}(\n\t${JSON.stringify(name)},\n\t{\n${columns.join("\n")}\n\t},\n\t(t) => [\n${keys.join("\n")}\n\t],\n);`;
	});
	const imports = pg
		? `import { bigint, boolean, index, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";`
		: `import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";`;
	return `${HEADER}
import { sql } from "drizzle-orm";
${imports}

${tables.join("\n\n")}
`;
}

/** The library's tables as SQL, the statements \`createTables\` runs, for a host's own files. */
export function renderSql(dialect: GenerateDialect = "postgres"): string {
	return renderStatements(HOST_TABLES.flatMap(([name, def]) => createTable(dialect, name, def)));
}

/** SQL statements as a migration file. */
export function renderStatements(statements: readonly string[]): string {
	return `${HEADER.replaceAll("//", "--")}\n${statements.map((s) => `${s};`).join("\n")}\n`;
}

const TS = {
	string: "string",
	integer: "number",
	boolean: "boolean",
	json: "unknown",
	timestamp: "string",
} as const;

/** The library's tables as a Kysely database interface; make them with \`--orm sql\`. */
export function renderKysely(): string {
	const tables = HOST_TABLES.map(([name, def]) => {
		const columns = Object.entries(def.fields).map(
			([column, field]) =>
				`\t\t${column}: ${TS[field.type]}${"nullable" in field ? " | null" : ""};`,
		);
		return `\t${name}: {\n${columns.join("\n")}\n\t};`;
	});
	return `${HEADER}
export interface DeriveDashboardsTables {
${tables.join("\n")}
}
`;
}
