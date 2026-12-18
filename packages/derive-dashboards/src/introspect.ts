import type { ColumnType, DbSchema, DbTableName } from "@derive-to/dashboards-core";
import { askedTables } from "./asked-tables";
import type { RunSql } from "./postgres-connection";

/** The schemas Postgres keeps for itself; nothing in them is the host's. */
const SYSTEM =
	"n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname NOT LIKE 'pg_toast%'";
const SEP = String.fromCodePoint(31);

/**
 * Narrows a statement to the tables asked for. They travel as one JSON text parameter, which
 * every driver sends the same way, and are matched by schema and name as a pair.
 */
const ASKED = `
JOIN jsonb_to_recordset($1::jsonb) AS asked(schema text, name text)
  ON n.nspname = asked.schema AND c.relname = asked.name`;

/**
 * The five reads of a catalog, over every table (`narrowed` empty) or over `ASKED`. Each has one
 * order, a table's keys, foreign keys and checks by their own ids, so a table reads the same
 * whether it is asked for alone or with every other.
 */
const statements = (narrowed: string) => [
	`
SELECT n.nspname, c.relname, c.relkind, c.reltuples
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace${narrowed}
WHERE c.relkind IN ('r', 'p', 'v', 'm', 'f') AND ${SYSTEM}
ORDER BY n.nspname, c.relname`,
	`
SELECT n.nspname, c.relname, a.attname, t.typname, NOT a.attnotnull,
  CASE WHEN t.typname = 'numeric' AND a.atttypmod > 0 THEN ((a.atttypmod - 4) >> 16) & 65535 END,
  CASE WHEN t.typname = 'numeric' AND a.atttypmod > 0 THEN (a.atttypmod - 4) & 65535 END
FROM pg_attribute a
JOIN pg_class c ON c.oid = a.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_type t ON t.oid = a.atttypid${narrowed}
WHERE a.attnum > 0 AND NOT a.attisdropped AND c.relkind IN ('r', 'p', 'v', 'm', 'f') AND ${SYSTEM}
ORDER BY n.nspname, c.relname, a.attnum`,
	`
SELECT n.nspname, c.relname, i.indisprimary, pg_get_expr(i.indpred, i.indrelid),
  (SELECT string_agg(a.attname, chr(31) ORDER BY k.ord) FROM unnest(i.indkey) WITH ORDINALITY k(num, ord)
   JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.num)
FROM pg_index i JOIN pg_class c ON c.oid = i.indrelid JOIN pg_namespace n ON n.oid = c.relnamespace${narrowed}
WHERE i.indisunique AND ${SYSTEM}
ORDER BY n.nspname, c.relname, i.indexrelid`,
	`
SELECT n.nspname, c.relname, r.relname,
  (SELECT string_agg(a.attname, chr(31) ORDER BY k.ord) FROM unnest(f.conkey) WITH ORDINALITY k(num, ord)
   JOIN pg_attribute a ON a.attrelid = f.conrelid AND a.attnum = k.num),
  (SELECT string_agg(a.attname, chr(31) ORDER BY k.ord) FROM unnest(f.confkey) WITH ORDINALITY k(num, ord)
   JOIN pg_attribute a ON a.attrelid = f.confrelid AND a.attnum = k.num),
  rn.nspname
FROM pg_constraint f JOIN pg_class c ON c.oid = f.conrelid JOIN pg_class r ON r.oid = f.confrelid
JOIN pg_namespace n ON n.oid = c.relnamespace JOIN pg_namespace rn ON rn.oid = r.relnamespace${narrowed}
WHERE f.contype = 'f' AND ${SYSTEM}
ORDER BY n.nspname, c.relname, f.oid`,
	`
SELECT n.nspname, c.relname, pg_get_constraintdef(k.oid)
FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid JOIN pg_namespace n ON n.oid = c.relnamespace${narrowed}
WHERE k.contype = 'c' AND ${SYSTEM}
ORDER BY n.nspname, c.relname, k.oid`,
];

const TYPES: Record<string, ColumnType> = {
	text: "text",
	varchar: "text",
	bpchar: "text",
	citext: "text",
	name: "text",
	uuid: "text",
	int2: "integer",
	int4: "integer",
	int8: "bigint",
	numeric: "numeric",
	float4: "float",
	float8: "float",
	bool: "boolean",
	timestamptz: "timestamptz",
	timestamp: "timestamp",
	date: "date",
	json: "json",
	jsonb: "json",
	bytea: "bytes",
};

const KINDS = { r: "table", p: "table", v: "view", m: "materialized_view", f: "foreign" } as const;

const str = (v: unknown): string => {
	if (typeof v === "string") return v;
	return typeof v === "number" || typeof v === "boolean" || typeof v === "bigint" ? String(v) : "";
};
const list = (v: unknown) => (v === null || v === undefined ? [] : str(v).split(SEP));
/**
 * Groups rows by their table, so each table's parts are read in one pass. Schema and name are
 * kept a pair, a map inside a map: a dot may be part of either, so joined text would not tell
 * `ops."eu.runs"` from `"ops.eu".runs`.
 */
function byTable(rows: readonly (readonly unknown[])[]) {
	const schemas = new Map<string, Map<string, (readonly unknown[])[]>>();
	for (const row of rows) {
		const schema = str(row[0]);
		const tables = schemas.get(schema) ?? new Map<string, (readonly unknown[])[]>();
		if (!schemas.has(schema)) schemas.set(schema, tables);
		const group = tables.get(str(row[1]));
		if (group === undefined) tables.set(str(row[1]), [row]);
		else group.push(row);
	}
	return (schema: unknown, table: unknown) => schemas.get(str(schema))?.get(str(table)) ?? [];
}

function column(row: readonly unknown[]): DbSchema["tables"][number]["columns"][number] {
	const typname = str(row[3]);
	return {
		name: str(row[2]),
		type: TYPES[typname] ?? "other",
		nullable: row[4] === true,
		...(typname === "citext" ? { collation: "citext" } : {}),
		...(row[5] === null || row[5] === undefined ? {} : { precision: Number(row[5]) }),
		...(row[6] === null || row[6] === undefined ? {} : { scale: Number(row[6]) }),
	};
}

/**
 * What a Postgres database says about its own tables: columns with types, nullability, numeric
 * precision and scale, unique keys (partial ones with their predicate), foreign keys and checks.
 * `init` proposes a model from it and `check` proves the model against it.
 */
type Rows = readonly (readonly unknown[])[];
type Lookup = (schema: unknown, table: unknown) => Rows;

const kindOf = (relkind: unknown): DbSchema["tables"][number]["kind"] => {
	const found = Object.entries(KINDS).find(([k]) => k === str(relkind));
	return found === undefined ? "table" : found[1];
};

const keyOf = (r: readonly unknown[]) => ({
	primary: r[2] === true,
	columns: list(r[4]),
	...(r[3] === null || r[3] === undefined ? {} : { where: str(r[3]) }),
});

const foreignKeyOf = (r: readonly unknown[]) => ({
	columns: list(r[3]),
	references: { schema: str(r[5]), table: str(r[2]), columns: list(r[4]) },
});

function tableOf(
	t: readonly unknown[],
	parts: { col: Lookup; uk: Lookup; fk: Lookup; ck: Lookup },
) {
	const estimate = Number(t[3]);
	return {
		schema: str(t[0]),
		name: str(t[1]),
		kind: kindOf(t[2]),
		columns: parts.col(t[0], t[1]).map((r) => column(r)),
		keys: parts.uk(t[0], t[1]).map((r) => keyOf(r)),
		foreignKeys: parts.fk(t[0], t[1]).map((r) => foreignKeyOf(r)),
		checks: parts.ck(t[0], t[1]).map((r) => str(r[2])),
		...(estimate >= 0 ? { rowEstimate: estimate } : {}),
	};
}

/** The five reads as one answer: over every table (`narrowed` empty), or the ones `params` names. */
async function read(run: RunSql, narrowed: string, params: readonly string[]): Promise<DbSchema> {
	const [tables, columns, keys, foreign, checks] = await Promise.all(
		statements(narrowed).map((q) => run(q, params)),
	);
	const parts = {
		col: byTable(columns ?? []),
		uk: byTable(keys ?? []),
		fk: byTable(foreign ?? []),
		ck: byTable(checks ?? []),
	};
	return { tables: (tables ?? []).map((t) => tableOf(t, parts)) };
}

/**
 * What a Postgres database says about its own tables: columns with types, nullability, numeric
 * precision and scale, unique keys (partial ones with their predicate), foreign keys and checks.
 * `init` proposes a model from it and `check` proves the model against it.
 */
export function introspectPostgres(run: RunSql): Promise<DbSchema> {
	return read(run, "", []);
}

/**
 * The same for `tables` alone: every statement reads those tables' rows of the catalog and no
 * others, and none is sent when no table that could be there is asked for.
 */
export async function introspectPostgresTables(
	run: RunSql,
	tables: readonly DbTableName[],
): Promise<DbSchema> {
	const asked = askedTables(tables);
	if (asked.length === 0) return { tables: [] };
	const found = await read(run, ASKED, [JSON.stringify(asked)]);
	return found;
}

/** `pg_typeof`'s names for the types `TYPES` reads by their catalog names. */
const TYPE_NAMES: Record<string, ColumnType> = {
	text: "text",
	"character varying": "text",
	character: "text",
	citext: "text",
	name: "text",
	uuid: "text",
	smallint: "integer",
	integer: "integer",
	bigint: "bigint",
	numeric: "numeric",
	real: "float",
	"double precision": "float",
	boolean: "boolean",
	"timestamp with time zone": "timestamptz",
	"timestamp without time zone": "timestamp",
	date: "date",
	json: "json",
	jsonb: "json",
	bytea: "bytes",
};

const quoted = (name: string) => `"${name.replaceAll('"', '""')}"`;

/**
 * The types of `columns` in the result of a source's own query, without reading a row: the
 * query cut to no rows is joined on to one row, so each column is a null of its own type for
 * `pg_typeof` to name. A column the query does not give fails with Postgres's own message.
 */
export async function describePostgres(
	run: RunSql,
	query: string,
	columns: readonly string[],
): Promise<DbSchema["tables"][number]["columns"]> {
	const body = query.trim().replace(/;$/u, "");
	const types = columns.map((c) => `pg_typeof(q.${quoted(c)})::text`).join(", ");
	const text = `SELECT ${types} FROM (SELECT 1) AS one LEFT JOIN (SELECT * FROM (${body}) AS s LIMIT 0) AS q ON true`;
	const [row] = await run(text, []);
	return columns.map((name, i) => {
		const pgType = str(row?.[i]);
		return {
			name,
			type: TYPE_NAMES[pgType] ?? "other",
			nullable: true,
			...(pgType === "citext" ? { collation: "citext" } : {}),
		};
	});
}
