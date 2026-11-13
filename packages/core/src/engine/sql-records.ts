import { instantSql, memberSql } from "./members";
import { prepare } from "./prepare";
import { read } from "./read";
import type { RecordsAsk } from "./reader";
import { decode, recordLayout } from "./record-layout";
import { type Fragment, ident, join, keyword, sql } from "./sql";
import type { SqlBase, SqlPass } from "./sql-pass";

/**
 * A page of the rows behind a query, ungrouped: ordered by the records order, then the
 * source's key, so pages never overlap or skip a row. Time columns read as instants.
 */
export async function sqlRecords(base: SqlBase, ask: RecordsAsk) {
	const { query } = ask;
	const { def, columns } = recordLayout(base.input.model, query.source);
	const pass: SqlPass = { ...base, query, span: ask.span, p: prepare(base.b, query, ask.span) };
	const { b, p } = pass;
	const value = (id: string, dim: (typeof columns)[number]["dim"]): Fragment =>
		dim.kind === "time" ? instantSql(b, "f", dim) : memberSql(b, p.scope, id).sql;
	// An instant or a date orders as its column does, so an index on the column serves the
	// order; other storage (text, epoch numbers, wall-clock time) orders by its instant.
	const ordered = (id: string, dim: (typeof columns)[number]["dim"]): Fragment =>
		dim.kind === "time" && (dim.storage === "timestamptz" || dim.storage === "date")
			? ident("f", dim.column)
			: value(id, dim);
	const order = [
		...ask.order.map(([n, dir]) => {
			const dim = def.dimensions[n];
			const v = dim === undefined ? sql`NULL` : ordered(`${query.source}.${n}`, dim);
			return sql`${v} ${keyword(dir === "asc" ? "ASC NULLS LAST" : "DESC NULLS LAST")}`;
		}),
		...ask.key.map((k) => sql`${ident("f", k)} ASC`),
	];
	const { limit, offset } = ask.page;
	const statement = sql`SELECT ${join(columns.map((c) => value(c.id, c.dim)))} FROM ${p.from} WHERE ${p.where} ORDER BY ${join(order)} LIMIT ${keyword(String(limit + 1))} OFFSET ${keyword(String(offset))}`;
	const raw = await read(pass, statement);
	return raw.map((r) => columns.map((c, i) => decode(c.dim, r[i])));
}
