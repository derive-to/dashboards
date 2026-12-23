import {
	type FieldType,
	type Row,
	type StoreDialect,
	TABLES,
	type TableName,
	type Where,
} from "@derive-to/dashboards-core";
import { answerInvalid } from "@derive-to/dashboards-core/engine";

/**
 * A statement: the text around the values, and the values, which are always parameters. Table
 * and column names come only from `TABLES` and are checked against it. Updates and deletes
 * return one row per row they changed, so the count needs nothing from the driver.
 */
export type Statement = { strings: readonly string[]; values: readonly unknown[] };

/** Builds a statement piece by piece: text is appended, values become parameters. */
class Builder {
	readonly #strings: string[] = [""];
	readonly #values: unknown[] = [];
	text(part: string): this {
		this.#strings[this.#strings.length - 1] += part;
		return this;
	}
	value(v: unknown): this {
		this.#values.push(v);
		this.#strings.push("");
		return this;
	}
	build(): Statement {
		return { strings: [...this.#strings], values: [...this.#values] };
	}
}

/** The table a statement is about, and the dialect it is written in. */
type On = { dialect: StoreDialect; table: TableName };

const quote = (name: string) => `"${name.replaceAll('"', '""')}"`;

function typeOf(table: TableName, field: string): FieldType | undefined {
	const fields: Record<string, { type: FieldType }> = TABLES[table].fields;
	return fields[field]?.type;
}

/** A column of the table, quoted; any other name is refused before it reaches SQL text. */
function column(on: On, field: string): string {
	if (typeOf(on.table, field) === undefined)
		throw new Error(`"${on.table}" has no field "${field}".`);
	return quote(field);
}

/** A value as the column stores it: JSON as text, cast by the statement on Postgres. */
function param(b: Builder, on: On, field: string, value: unknown): Builder {
	const type = typeOf(on.table, field);
	if (value === null || value === undefined) return b.value(null);
	if (type === "boolean") return b.value(value === true);
	if (type !== "json") return b.value(value);
	const text = JSON.stringify(value);
	return on.dialect === "postgres" ? b.text("CAST(").value(text).text(" AS jsonb)") : b.value(text);
}

const OPS = { eq: "=", ne: "<>", lt: "<", lte: "<=", gt: ">", gte: ">=" } as const;

function inList(b: Builder, on: On, c: Where): void {
	const list: readonly unknown[] = Array.isArray(c.value) ? c.value : [];
	if (list.length === 0) {
		b.text("FALSE");
		return;
	}
	b.text(`${column(on, c.field)} IN (`);
	for (const [i, v] of list.entries()) param(i === 0 ? b : b.text(", "), on, c.field, v);
	b.text(")");
}

function condition(b: Builder, on: On, c: Where): void {
	const op = c.op ?? "eq";
	const col = column(on, c.field);
	if (op === "isNull") b.text(`${col} IS NULL`);
	else if (op === "notNull") b.text(`${col} IS NOT NULL`);
	else if (op === "in") inList(b, on, c);
	else param(b.text(`${col} ${OPS[op]} `), on, c.field, c.value);
}

function where(b: Builder, on: On, conditions: readonly Where[]): Builder {
	for (const [i, c] of conditions.entries())
		condition(b.text(i === 0 ? " WHERE " : " AND "), on, c);
	return b;
}

export function insert(dialect: StoreDialect, table: TableName, data: Row): Statement {
	return insertAll(dialect, table, [data]);
}

/** One INSERT of every row, each with the first row's fields: one round trip for a batch. */
export function insertAll(
	dialect: StoreDialect,
	table: TableName,
	rows: readonly Row[],
): Statement {
	const on = { dialect, table };
	const fields = Object.keys(rows[0] ?? {});
	const b = new Builder().text(
		`INSERT INTO ${quote(table)} (${fields.map((f) => column(on, f)).join(", ")}) VALUES `,
	);
	for (const [r, data] of rows.entries()) {
		b.text(r === 0 ? "(" : ", (");
		for (const [i, f] of fields.entries()) param(i === 0 ? b : b.text(", "), on, f, data[f]);
		b.text(")");
	}
	return b.build();
}

export type Select = {
	table: TableName;
	/** The columns read; all of them without it. */
	fields?: readonly string[];
	where?: readonly Where[];
	orderBy?: readonly { field: string; direction: "asc" | "desc" }[];
	limit?: number;
	offset?: number;
};

export function select(dialect: StoreDialect, s: Select): Statement {
	const on = { dialect, table: s.table };
	const read = s.fields?.map((field) => column(on, field)).join(", ") ?? "*";
	const b = where(new Builder().text(`SELECT ${read} FROM ${quote(s.table)}`), on, s.where ?? []);
	const order = (s.orderBy ?? []).map(
		(o) => `${column(on, o.field)} ${o.direction === "asc" ? "ASC" : "DESC"}`,
	);
	if (order.length > 0) b.text(` ORDER BY ${order.join(", ")}`);
	if (s.limit !== undefined) b.text(" LIMIT ").value(s.limit);
	if (s.offset !== undefined) b.text(" OFFSET ").value(s.offset);
	return b.build();
}

export function update(
	dialect: StoreDialect,
	table: TableName,
	conditions: readonly Where[],
	set: Row,
): Statement {
	const on = { dialect, table };
	const b = new Builder().text(`UPDATE ${quote(table)} SET `);
	for (const [i, f] of Object.keys(set).entries())
		param(b.text(`${i === 0 ? "" : ", "}${column(on, f)} = `), on, f, set[f]);
	return where(b, on, conditions).text(" RETURNING 1").build();
}

export function remove(
	dialect: StoreDialect,
	table: TableName,
	conditions: readonly Where[],
): Statement {
	const on = { dialect, table };
	const b = new Builder().text(`DELETE FROM ${quote(table)}`);
	return where(b, on, conditions).text(" RETURNING 1").build();
}

export function count(
	dialect: StoreDialect,
	table: TableName,
	conditions: readonly Where[],
): Statement {
	const on = { dialect, table };
	const b = new Builder().text(`SELECT count(*) AS n FROM ${quote(table)}`);
	return where(b, on, conditions).build();
}

/** A timestamp column's value as ISO text; anything the driver returns that is not a time is its fault. */
function timestamp(at: string, value: unknown): string {
	const date =
		value instanceof Date || typeof value === "string" || typeof value === "number"
			? new Date(value)
			: undefined;
	if (date !== undefined && !Number.isNaN(date.getTime())) return date.toISOString();
	throw answerInvalid(at, `the driver returned ${String(value)} where a time was expected.`);
}

function decodeValue(at: string, type: FieldType | undefined, value: unknown): unknown {
	if (value === null || value === undefined) return null;
	if (type === "integer") return Number(value);
	if (type === "boolean") return value === true || value === 1;
	if (type === "json") return typeof value === "string" ? (JSON.parse(value) as unknown) : value;
	return type === "timestamp" ? timestamp(at, value) : value;
}

/** A row as the store reads it: integers as numbers, JSON parsed, timestamps as ISO text. */
export function decodeRow(table: TableName, raw: Row): Row {
	return Object.fromEntries(
		Object.entries(raw).map(([name, value]) => [
			name,
			decodeValue(`${table}.${name}`, typeOf(table, name), value),
		]),
	);
}
