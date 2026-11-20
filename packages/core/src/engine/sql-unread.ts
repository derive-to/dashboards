import type { WireQuery } from "../query/types";
import { INSTANTS } from "../time/instant";
import type { Unread } from "../value/stored";
import { instantSql } from "./members";
import { factRows } from "./prepare";
import { read } from "./read";
import { type Fragment, ident, sql } from "./sql";
import type { SqlBase } from "./sql-pass";
import { queryTime } from "./time";

/** Whether the database's own type reads a storage: then every stored value is an instant. */
const typed = (storage: unknown) => storage === "timestamptz" || storage === "date";

/** A row whose time is set but is no instant: it does not parse, its rule excludes it, or it is out of range. */
function unreadSql(column: Fragment, instant: Fragment): Fragment {
	// The instant once, as its distance from the first: one parse of the text per row.
	const [from, last] = [String(INSTANTS.from), String(INSTANTS.to - INSTANTS.from - 1n)];
	const known = sql`(${instant} - CAST(${from} AS bigint)) BETWEEN 0 AND CAST(${last} AS bigint)`;
	return sql`${column} IS NOT NULL AND NOT COALESCE(${known}, FALSE)`;
}

/**
 * The time values a query's answer leaves out because they do not read as their column's
 * storage, counted in one statement over the rows the query reads without its range (an
 * unread time is in no range). A `timestamptz` or `date` column is read by the database's own
 * type, and an exact column by its numeric type, so neither has a value that does not read.
 */
export async function sqlUnread(base: SqlBase, query: WireQuery): Promise<Unread[]> {
	const time = queryTime(base.b, query);
	if (time === undefined || typed(time.storage)) return [];
	const rows = factRows(base.b, query);
	const test = unreadSql(ident("f", time.column), instantSql(base.b, "f", time));
	const body = sql`SELECT count(*) FROM ${rows.from} WHERE ${rows.where} AND ${test}`;
	const [row] = await read(base, body);
	const count = Number(row?.[0] ?? 0);
	return count === 0 ? [] : [{ source: query.source, column: time.column, count }];
}
