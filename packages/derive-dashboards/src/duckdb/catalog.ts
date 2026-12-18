import type {
	ColumnType,
	DbSchema,
	IntrospectOptions,
	ReadSession,
} from "@derive-to/dashboards-core";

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

const TABLES = `SELECT schema_name,table_name,'table' FROM duckdb_tables() WHERE NOT internal AND database_name=current_database()
UNION ALL SELECT schema_name,view_name,'view' FROM duckdb_views() WHERE NOT internal AND database_name=current_database()
ORDER BY 1,2`;
const COLUMNS = `SELECT schema_name,table_name,column_name,data_type,is_nullable FROM duckdb_columns()
WHERE NOT internal AND database_name=current_database() ORDER BY column_index`;
const CONSTRAINTS = `SELECT schema_name,table_name,constraint_type,constraint_column_names,referenced_table,referenced_column_names,constraint_text
FROM duckdb_constraints() WHERE database_name=current_database() ORDER BY constraint_index`;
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
/** Whether a table is one of those asked for: every table, when none are named. */
function askedFor(only: IntrospectOptions) {
	if (only.tables === undefined) return () => true;
	const wanted = new Set(only.tables.map((t) => JSON.stringify([t.schema, t.name])));
	return (table: readonly unknown[]) => wanted.has(JSON.stringify(table.slice(0, 2)));
}
export async function catalog(
	session: ReadSession,
	defaultSchema: string,
	only: IntrospectOptions = {},
): Promise<DbSchema> {
	const read = async (text: string) => (await session.run({ text, params: [] })).rows;
	const tables = (await read(TABLES)).filter(askedFor(only));
	const cols = byTable(await read(COLUMNS));
	const rules = byTable(await read(CONSTRAINTS));
	return {
		defaultSchema,
		tables: tables.map((t) => ({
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
