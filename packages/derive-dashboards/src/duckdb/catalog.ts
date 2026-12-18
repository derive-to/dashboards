import type { ColumnType, DbSchema, DbTableName, ReadSession } from "@derive-to/dashboards-core";

type Table = DbSchema["tables"][number];
type Column = Table["columns"][number];

const TYPES: Record<string, ColumnType> = {
	VARCHAR: "text",
	UUID: "text",
	BOOLEAN: "boolean",
	DATE: "date",
	JSON: "json",
	BLOB: "bytes",
	TINYINT: "integer",
	UTINYINT: "integer",
	SMALLINT: "integer",
	USMALLINT: "integer",
	INTEGER: "integer",
	UINTEGER: "integer",
	BIGINT: "bigint",
	UBIGINT: "bigint",
	HUGEINT: "bigint",
	UHUGEINT: "bigint",
	BIGNUM: "bigint",
	FLOAT: "float",
	DOUBLE: "float",
	TIMESTAMP: "timestamp",
	TIMESTAMP_S: "timestamp",
	TIMESTAMP_MS: "timestamp",
	TIMESTAMP_NS: "timestamp",
	"TIMESTAMP WITH TIME ZONE": "timestamptz",
};
function column(name: string, type: string, nullable: boolean): Column {
	const decimal = /^DECIMAL\((\d+),\s*(\d+)\)$/u.exec(type);
	if (decimal)
		return {
			name,
			type: "numeric",
			nullable,
			precision: Number(decimal[1]),
			scale: Number(decimal[2]),
		};
	return { name, type: TYPES[type] ?? "other", nullable };
}
const names = (value: unknown): string[] =>
	Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
const string = (value: unknown): string => (typeof value === "string" ? value : "");

/**
 * The three reads of the catalog. `asked` narrows each to the tables asked for by joining on
 * the column that names its table, and is empty when every table is read.
 */
const statements = (asked: (named: string) => string) => ({
	tables: `SELECT schema_name,table_name,'table' FROM duckdb_tables()${asked("table_name")} WHERE NOT internal AND database_name=current_database()
UNION ALL SELECT schema_name,view_name,'view' FROM duckdb_views()${asked("view_name")} WHERE NOT internal AND database_name=current_database()
ORDER BY 1,2`,
	columns: `SELECT schema_name,table_name,column_name,data_type,is_nullable FROM duckdb_columns()${asked("table_name")}
WHERE NOT internal AND database_name=current_database() ORDER BY column_index`,
	constraints: `SELECT schema_name,table_name,constraint_type,constraint_column_names,referenced_table,referenced_column_names,constraint_text
FROM duckdb_constraints()${asked("table_name")} WHERE database_name=current_database() ORDER BY constraint_index`,
});

/** Every table: nothing joined, nothing bound. */
const EVERY = { asked: () => "", params: [] };

const UTF8 = new TextEncoder();
const hex = (text: string) =>
	Array.from(UTF8.encode(text), (byte) => byte.toString(16).padStart(2, "0")).join("");

/**
 * The tables asked for as one bound value, so their names are a value and never part of the
 * statement, and the statement is the same for one table as for thousands. Each pair is sent as
 * `hex(schema):hex(name)`, the pairs joined by commas: hex, so no name can hold a separator.
 * A name is matched by its bytes and not as text, so a database opened with a collation that
 * compares text without case or accents still answers for the exact name and no other.
 */
function only(tables: readonly DbTableName[]) {
	const pairs = `SELECT unhex(split_part(pair, ':', 1)) AS s, unhex(split_part(pair, ':', 2)) AS n
FROM (SELECT unnest(string_split($1, ',')) AS pair)`;
	return {
		asked: (named: string) =>
			` JOIN (${pairs}) AS asked ON asked.s = encode(schema_name) AND asked.n = encode(${named})`,
		params: [tables.map((t) => `${hex(t.schema)}:${hex(t.name)}`).join(",")],
	};
}
type Rows = readonly (readonly unknown[])[];
function byTable(rows: Rows) {
	const groups = new Map<string, (readonly unknown[])[]>();
	for (const row of rows) {
		const key = JSON.stringify(row.slice(0, 2));
		const group = groups.get(key);
		if (group) group.push(row);
		else groups.set(key, [row]);
	}
	return (table: readonly unknown[]) => groups.get(JSON.stringify(table.slice(0, 2))) ?? [];
}
function constraints(rows: Rows) {
	return {
		keys: rows
			.filter((r) => r[2] === "PRIMARY KEY" || r[2] === "UNIQUE")
			.map((r) => ({ primary: r[2] === "PRIMARY KEY", columns: names(r[3]) })),
		foreignKeys: rows
			.filter((r) => r[2] === "FOREIGN KEY")
			.map((r) => ({
				columns: names(r[3]),
				references: { table: string(r[4]), columns: names(r[5]) },
			})),
		checks: rows.filter((r) => r[2] === "CHECK").map((r) => string(r[6])),
	};
}
/**
 * What a DuckDB database says about its tables and views. Given `tables` (each once, at least
 * one), the reads fetch those tables' rows of the catalog and no others.
 */
export async function catalog(
	session: ReadSession,
	defaultSchema: string,
	tables?: readonly DbTableName[],
): Promise<DbSchema> {
	const { asked, params } = tables === undefined ? EVERY : only(tables);
	const sql = statements(asked);
	const read = async (text: string) => (await session.run({ text, params })).rows;
	const found = await read(sql.tables);
	const cols = byTable(await read(sql.columns));
	const rules = byTable(await read(sql.constraints));
	return {
		defaultSchema,
		tables: found.map((t) => ({
			schema: string(t[0]),
			name: string(t[1]),
			kind: t[2] === "view" ? "view" : "table",
			columns: cols(t).map((r) => column(string(r[2]), string(r[3]), r[4] === true)),
			...constraints(rules(t)),
		})),
	};
}

export async function describe(session: ReadSession, sql: string, columns: readonly string[]) {
	const selected = columns.map((c) => `q."${c.replaceAll('"', '""')}"`).join(", ");
	const body = sql.trim().replace(/;$/u, "");
	const result = await session.run({
		text: `DESCRIBE SELECT ${selected || "*"} FROM (${body}\n) AS q`,
		params: [],
	});
	return result.rows.map((r) => column(string(r[0]), string(r[1]), r[2] !== "NO"));
}
