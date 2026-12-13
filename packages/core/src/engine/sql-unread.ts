import { answerInvalid } from "../error/refusal";
import { readColumns } from "../model/storage";
import type { WireQuery } from "../query/types";
import { INSTANTS } from "../time/instant";
import type { Unread } from "../value/stored";
import { spanOf } from "./checks";
import { instantSql } from "./members";
import { minorUnits } from "./numbers";
import { factRows } from "./prepare";
import { read } from "./read";
import { type Fragment, ident, join, sql } from "./sql";
import type { SqlBase } from "./sql-pass";
import { queryTime } from "./time";

function countAt(rows: readonly (readonly unknown[])[], width: number, at: number): number {
	const value = rows[0]?.[at];
	if (rows.length !== 1 || rows[0]?.length !== width || !/^\d+$/u.test(String(value)))
		throw answerInvalid("unread", "Expected one unread count per checked column.");
	return Number(value);
}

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
 * The time values that do not read, over the rows the query reads without its range (an
 * unread time is in no range). A `timestamptz` or `date` column is read by the database's own
 * type, so it has none.
 */
async function timeUnread(base: SqlBase, query: WireQuery): Promise<Unread[]> {
	const time = queryTime(base.b, query);
	if (time === undefined || typed(time.storage)) return [];
	const rows = factRows(base.b, query);
	const test = unreadSql(ident("f", time.column), instantSql(base.b, "f", time));
	const body = sql`SELECT count(*) FROM ${rows.from} WHERE ${rows.where} AND ${test}`;
	const count = countAt(await read(base, body), 1, 0);
	return count === 0 ? [] : [{ source: query.source, column: time.column, count }];
}

/**
 * The exact values that are set but are no operand (`minorUnits` gives none: past the scale or
 * the operand bound), over the rows the query aggregates, in one statement. Only when a read
 * noted one (`storedPart`): an answer whose values all read runs no statement for this.
 */
async function exactUnread(base: SqlBase, query: WireQuery): Promise<Unread[]> {
	const columns = readColumns(base.b.model, query).flatMap((c) => (c.kind === "exact" ? [c] : []));
	if (columns.length === 0 || !base.seen.unread) return [];
	const rows = factRows(base.b, query, spanOf(base.input, query));
	const counts = columns.map((c) => {
		const column = ident("f", c.column);
		const units = minorUnits(base.b, column, c.numeric);
		return sql`count(*) FILTER (WHERE ${column} IS NOT NULL AND ${units} IS NULL)`;
	});
	const result = await read(
		base,
		sql`SELECT ${join(counts)} FROM ${rows.from} WHERE ${rows.where}`,
	);
	return columns.flatMap((c, i) => {
		const count = countAt(result, columns.length, i);
		return count === 0 ? [] : [{ source: query.source, column: c.column, count }];
	});
}

/**
 * The values a query's answer leaves out because they do not read as their column's storage,
 * by column, in the order every engine counts them (`readColumns`): its time, then its exact
 * columns.
 */
export async function sqlUnread(base: SqlBase, query: WireQuery): Promise<Unread[]> {
	return [...(await timeUnread(base, query)), ...(await exactUnread(base, query))];
}
