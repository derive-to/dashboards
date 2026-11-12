import type { Field, FieldType, TableDef } from "./schema";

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

/** The statements that create one table, its unique keys and its indexes. */
export function createTable(
	dialect: StoreDialect,
	name: string,
	def: TableDef,
	ifNotExists = false,
): string[] {
	const columns = Object.entries(def.fields).map(([n, f]) => column(dialect, n, f));
	const key = `PRIMARY KEY (${def.primaryKey.map(q).join(", ")})`;
	const create = ifNotExists ? "CREATE TABLE IF NOT EXISTS" : "CREATE TABLE";
	const table = `${create} ${q(name)} (${[...columns, key].join(", ")})`;
	const unique = (def.unique ?? []).map(
		(u) =>
			`CREATE UNIQUE INDEX ${q(u.name)} ON ${q(name)} (${u.fields.map(q).join(", ")})${
				u.whereNull === undefined ? "" : ` WHERE ${q(u.whereNull)} IS NULL`
			}`,
	);
	const indexes = (def.indexes ?? []).map(
		(i) => `CREATE INDEX ${q(i.name)} ON ${q(name)} (${i.fields.map(q).join(", ")})`,
	);
	return [table, ...unique, ...indexes];
}
