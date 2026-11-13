import { type Field, type FieldType, TABLES, type TableDef } from "./schema";

export type StoreDialect = "postgres" | "sqlite";

const TYPES: Record<StoreDialect, Record<FieldType, string>> = {
	postgres: {
		string: "text",
		integer: "bigint",
		boolean: "boolean",
		json: "jsonb",
		timestamp: "timestamptz",
	},
	sqlite: {
		string: "text",
		integer: "integer",
		boolean: "integer",
		json: "text",
		timestamp: "text",
	},
};

const q = (name: string) => `"${name.replaceAll('"', '""')}"`;

function column(dialect: StoreDialect, name: string, field: Field): string {
	return `${q(name)} ${TYPES[dialect][field.type]}${field.nullable === true ? "" : " NOT NULL"}`;
}

/** The statements that create one table, its unique keys and its indexes, if they are not there. */
export function createTable(dialect: StoreDialect, name: string, def: TableDef): string[] {
	const columns = Object.entries(def.fields).map(([n, f]) => column(dialect, n, f));
	const key = `PRIMARY KEY (${def.primaryKey.map(q).join(", ")})`;
	const table = `CREATE TABLE IF NOT EXISTS ${q(name)} (${[...columns, key].join(", ")})`;
	const unique = (def.unique ?? []).map(
		(u) =>
			`CREATE UNIQUE INDEX IF NOT EXISTS ${q(u.name)} ON ${q(name)} (${u.fields.map(q).join(", ")})${
				u.whereNull === undefined ? "" : ` WHERE ${q(u.whereNull)} IS NULL`
			}`,
	);
	const indexes = (def.indexes ?? []).map(
		(i) => `CREATE INDEX IF NOT EXISTS ${q(i.name)} ON ${q(name)} (${i.fields.map(q).join(", ")})`,
	);
	return [table, ...unique, ...indexes];
}

/** Every statement of the library's schema, in order: what `createTables` runs and `generate` writes. */
export function schemaStatements(dialect: StoreDialect): string[] {
	return Object.entries(TABLES).flatMap(([name, def]) => createTable(dialect, name, def));
}

/** One statement per table that reads every column the schema has, and so fails on an older table. */
export function schemaChecks(): { table: string; statement: string }[] {
	return Object.entries(TABLES).map(([name, def]) => ({
		table: name,
		statement: `SELECT ${Object.keys(def.fields)
			.map((f) => q(f))
			.join(", ")} FROM ${q(name)} WHERE 1 = 0`,
	}));
}
