import type { WireQuery } from "../query/types";
import type { ReadSession } from "../types/source";
import { passFor, readable, startBase } from "./context";
import type { Dialect } from "./dialect";
import { instantSql, memberSql } from "./members";
import { read } from "./read";
import { type Column, decode, type RecordPage, recordLayout } from "./record-layout";
import { type Fragment, ident, join, keyword, sql } from "./sql";
import type { EngineInput } from "./types";

/**
 * A page of the rows behind a query, ungrouped: the same tenant, policy, locks, required
 * filters, query filters and range as its answer, with the source's records columns. Ordered
 * by the records order, then the source's key, so pages never overlap or skip a row.
 */
export async function runRecords(
	input: EngineInput,
	page: { limit: number; offset: number },
	session: ReadSession,
	dialect: Dialect,
): Promise<RecordPage> {
	const { query, model } = input;
	const { def, columns, order: sort, key } = recordLayout(model, query.source);
	if (columns.length === 0) return { columns: [], rows: [] };
	const base = startBase(input, session, dialect);
	if (!readable(base.b.plan, query.source)) return { columns: columns.map((c) => c.id), rows: [] };
	const shaped: WireQuery = {
		...query,
		dimensions: columns.map((c, i) => ({ as: `d${i + 1}` as const, member: c.id })),
	};
	const pass = passFor(base, shaped);
	const { b, p } = pass;
	const value = (c: Column): Fragment =>
		c.dim.kind === "time" ? instantSql(b, "f", c.dim) : memberSql(b, p.scope, c.id).sql;
	const order = [
		...sort.map(([n, dir]) => {
			const dim = def.dimensions[n];
			const v = dim === undefined ? sql`NULL` : value({ id: `${query.source}.${n}`, dim });
			return sql`${v} ${keyword(dir === "asc" ? "ASC NULLS LAST" : "DESC NULLS LAST")}`;
		}),
		...key.map((k) => sql`${ident("f", k)} ASC`),
	];
	const statement = sql`SELECT ${join(columns.map((c) => value(c)))} FROM ${p.from} WHERE ${p.where} ORDER BY ${join(order)} LIMIT ${keyword(String(page.limit + 1))} OFFSET ${keyword(String(page.offset))}`;
	const raw = await read(pass, statement);
	const rows = raw.slice(0, page.limit).map((r) => columns.map((c, i) => decode(c.dim, r[i])));
	return {
		columns: columns.map((c) => c.id),
		rows,
		...(raw.length > page.limit ? { next: page.offset + page.limit } : {}),
	};
}

export type { RecordPage };
