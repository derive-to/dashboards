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

/** A default as a SQL literal: text quoted, a boolean as the dialect stores it. */
function literal(dialect: StoreDialect, value: string | number | boolean): string {
	if (typeof value === "string") return `'${value.replaceAll("'", "''")}'`;
	if (typeof value === "boolean") return dialect === "postgres" ? String(value) : value ? "1" : "0";
	return String(value);
}

function column(dialect: StoreDialect, name: string, field: Field): string {
	const required = field.nullable === true ? "" : " NOT NULL";
	const fallback = field.default === undefined ? "" : ` DEFAULT ${literal(dialect, field.default)}`;
	return `${q(name)} ${TYPES[dialect][field.type]}${required}${fallback}`;
}

/**
 * The statements that create one table, its unique keys and its indexes, if they are not there.
 * Given a `schema`, the table is made in it (its keys and indexes go with it); otherwise where the
 * connection makes an unqualified table.
 */
export function createTable(
	dialect: StoreDialect,
	name: string,
	def: TableDef,
	schema?: string,
): string[] {
	const target = schema === undefined ? q(name) : `${q(schema)}.${q(name)}`;
	const columns = Object.entries(def.fields).map(([n, f]) => column(dialect, n, f));
	const key = `PRIMARY KEY (${def.primaryKey.map(q).join(", ")})`;
	const table = `CREATE TABLE IF NOT EXISTS ${target} (${[...columns, key].join(", ")})`;
	const unique = (def.unique ?? []).map(
		(u) =>
			`CREATE UNIQUE INDEX IF NOT EXISTS ${q(u.name)} ON ${target} (${u.fields.map(q).join(", ")})${
				u.whereNull === undefined ? "" : ` WHERE ${q(u.whereNull)} IS NULL`
			}`,
	);
	const indexes = (def.indexes ?? []).map(
		(i) => `CREATE INDEX IF NOT EXISTS ${q(i.name)} ON ${target} (${i.fields.map(q).join(", ")})`,
	);
	return [table, ...unique, ...indexes];
}

/** Every statement of the library's schema, in order: what `createTables` runs and `generate` writes. */
export function schemaStatements(dialect: StoreDialect): string[] {
	return Object.entries(TABLES).flatMap(([name, def]) => createTable(dialect, name, def));
}

/**
 * Reads the `dd_` columns a database has, from its own catalog, as rows of
 * `{ table, column, schema }`, each table where the store's queries find it (on Postgres, through
 * the whole search path; SQLite has no schema): the way better-auth reads a schema before it
 * migrates. Nothing is inferred from an error, so a dropped connection or a missing grant is that
 * error, never "the column is missing".
 */
export const CATALOG: Record<StoreDialect, string> = {
	// Each table as an unqualified name finds it: in the first schema of the search path that has it.
	postgres: `SELECT c.table_schema AS "schema", c.table_name AS "table", c.column_name AS "column" FROM information_schema.columns AS c WHERE c.table_name LIKE 'dd!_%' ESCAPE '!' AND c.table_schema = (SELECT p.name FROM unnest(current_schemas(false)) WITH ORDINALITY AS p(name, n) WHERE EXISTS (SELECT 1 FROM information_schema.tables AS t WHERE t.table_schema = p.name AND t.table_name = c.table_name) ORDER BY p.n LIMIT 1)`,
	sqlite: `SELECT m.name AS "table", p.name AS "column" FROM sqlite_master AS m JOIN pragma_table_info(m.name) AS p WHERE m.type = 'table' AND m.name LIKE 'dd!_%' ESCAPE '!'`,
};

/**
 * How to bring one table up to the schema: the statements that make it, and for each column
 * that is nullable or has a default the statement that adds it to an older table. A release only
 * adds tables and such columns, so rows are kept; a required column with no default has no
 * `add` and is refused. On Postgres the add is `IF NOT EXISTS`, so two instances can run it.
 */
export type TableCheck = {
	table: string;
	/** Makes the table, then its keys and indexes, each only if missing. */
	create: string[];
	columns: { name: string; add?: string }[];
};

/**
 * Every table's check, for `createTables` and `generate --diff`. A missing table is made in
 * `schema` when one is given: the schema the other `dd_` tables are in.
 */
export function schemaChecks(dialect: StoreDialect, schema?: string): TableCheck[] {
	const adds = dialect === "postgres" ? "ADD COLUMN IF NOT EXISTS" : "ADD COLUMN";
	return Object.entries(TABLES).map(([table, def]) => ({
		table,
		create: createTable(dialect, table, def, schema),
		columns: Object.entries(def.fields).map(([name, field]: [string, Field]) => ({
			name,
			...(field.nullable === true || field.default !== undefined
				? { add: `ALTER TABLE ${q(table)} ${adds} ${column(dialect, name, field)}` }
				: {}),
		})),
	}));
}
