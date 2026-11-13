import type { WireQuery } from "../query/types";
import type { Span } from "../time/range";
import type { Primitive } from "../types/primitives";
import { type Build, filterMembers, relation, type Scope, scopeFrom } from "./build";
import { filterSql, guardSql } from "./filter";
import type { ValueType } from "./leaf";
import { bound, type MeasureCols, measureCols, measureFilters, queryMeasures } from "./measure";
import { type MemberSql, memberSql } from "./members";
import { type Fragment, ident, join, keyword, sql } from "./sql";
import { bucketSql, queryTime, rangeSql } from "./time";

type KeyCol = { sql: Fragment; type: ValueType; label?: Fragment; join?: Fragment };

/** What every level of one query shares: the fact scope, its WHERE, group keys and measures. */
export type Prepared = {
	/** The fact under its alias, with the joins the query's members need. */
	scope: Scope;
	from: Fragment;
	/** `from` and what the keys read: the fold of each value of a key that compares without case. */
	keyed: Fragment;
	where: Fragment;
	keys: readonly KeyCol[];
	bucket?: Fragment;
	measures: readonly MeasureCols[];
};

export type Level = {
	bucket: boolean;
	keys: boolean;
	/** Only the rows whose key is (or, negated, is not) one of these. */
	restrict?: { keys: readonly (readonly Primitive[])[]; negate: boolean };
	/** One row per group present: no row at all when nothing matched. */
	nonEmpty?: boolean;
	/** Rank in the database: ORDER BY these, then LIMIT `take`. */
	order?: readonly Fragment[];
	take?: number;
};

const and = (parts: readonly Fragment[]) =>
	parts.length === 0 ? sql`TRUE` : join(parts, sql` AND `);

type Rows = { from: Fragment; where: Fragment };

/**
 * A key that compares without case is folded once per distinct value of the query's rows, not
 * once per row: the rows join those values and their folds. The values are grouped, so Postgres
 * cannot pull the fold up to every joined row, and fenced by OFFSET 0, so it cannot push a test
 * on the fold down below the grouping either.
 */
function keyCol(b: Build, m: MemberSql, rows: Rows, i: number): KeyCol {
	if (m.type !== "string") return { sql: m.sql, type: m.type };
	// Keys compare and order by code point, as the shape step does.
	const raw = b.dialect.binary(m.sql);
	if (m.collation !== "ci") return { sql: raw, type: m.type };
	const alias = `fold_k${i}`;
	const values = sql`SELECT ${raw} AS raw, ${b.dialect.fold(raw)} AS folded FROM ${rows.from} WHERE ${rows.where} GROUP BY 1 OFFSET 0`;
	return {
		sql: b.dialect.binary(ident(alias, "folded")),
		type: "string",
		label: sql`min(${raw})`,
		join: sql`LEFT JOIN (${values}) AS ${ident(alias)} ON ${ident(alias, "raw")} = ${raw}`,
	};
}

export function prepare(b: Build, query: WireQuery, span: Span | undefined): Prepared {
	const measures = queryMeasures(b, query);
	const filter = bound(query.filters);
	const dims = (query.dimensions ?? []).map((d) => d.member);
	const members = [
		...dims,
		...filterMembers(filter),
		...measures.flatMap((m) =>
			measureFilters(b, query.source, m.def, m.line).flatMap((f) => filterMembers(f)),
		),
	];
	const fact = scopeFrom(
		b,
		{ source: query.source, alias: "f", relation: relation(b, query.source) },
		members,
	);
	const time = queryTime(b, query);
	const grain = query.time?.grain;
	const where = [
		...(filter === undefined ? [] : [filterSql(b, fact.scope, filter)]),
		...b.plan.guards.map((g) => guardSql(b, fact.scope, g)),
		...(time === undefined || span === undefined ? [] : [rangeSql(b, "f", time, span)]),
	];
	const rows = { from: fact.from, where: and(where) };
	const keys = dims.map((id, i) => keyCol(b, memberSql(b, fact.scope, id), rows, i));
	const folds = keys.flatMap((k) => (k.join === undefined ? [] : [k.join]));
	return {
		scope: fact.scope,
		...rows,
		keyed: folds.length === 0 ? fact.from : sql`${fact.from} ${join(folds, sql` `)}`,
		keys,
		...(time === undefined || grain === undefined || span === undefined
			? {}
			: { bucket: bucketSql(b, time, grain, span) }),
		measures: measures.map((m) => measureCols(b, fact.scope, m.def, m.line)),
	};
}

const TYPES = { string: "text", number: "float", boolean: "boolean" } as const;

function restrictSql(b: Build, p: Prepared, restrict: NonNullable<Level["restrict"]>): Fragment {
	if (restrict.keys.length === 0) return restrict.negate ? sql`TRUE` : sql`FALSE`;
	const rows = restrict.keys.map(
		(key) =>
			sql`(${join(p.keys.map((k, i) => b.dialect.cast(sql`${key[i] ?? null}`, TYPES[k.type])))})`,
	);
	const names = p.keys.map((_k, i) => ident(`k${i}`));
	const match = p.keys.map((k, i) => sql`${ident("kept", `k${i}`)} IS NOT DISTINCT FROM ${k.sql}`);
	const exists = sql`EXISTS (SELECT 1 FROM (VALUES ${join(rows)}) AS kept(${join(names)}) WHERE ${and(match)})`;
	return restrict.negate ? sql`NOT ${exists}` : exists;
}

/** HAVING for an ungrouped level that must not invent a row, then ORDER BY and LIMIT. */
function tail(level: Level, grouped: number): Fragment {
	const having = level.nonEmpty === true && grouped === 0 ? sql` HAVING count(*) > 0` : sql``;
	const order = level.order === undefined ? sql`` : sql` ORDER BY ${join(level.order)}`;
	const take = level.take === undefined ? sql`` : sql` LIMIT ${keyword(String(level.take))}`;
	return sql`${having}${order}${take}`;
}

/** One level as a SELECT: [bucket][keys][labels][measure columns], grouped as asked. */
export function levelSql(b: Build, p: Prepared, level: Level): Fragment {
	const groupBy = [
		...(level.bucket && p.bucket ? [p.bucket] : []),
		...(level.keys ? p.keys.map((k) => k.sql) : []),
	];
	const labels = level.keys ? p.keys.flatMap((k) => (k.label === undefined ? [] : [k.label])) : [];
	const select = [...groupBy, ...labels, ...p.measures.flatMap((m) => m.sql)];
	const where =
		level.restrict === undefined ? p.where : and([p.where, restrictSql(b, p, level.restrict)]);
	const positions = groupBy.map((_g, i) => keyword(String(i + 1)));
	const group = groupBy.length === 0 ? sql`` : sql` GROUP BY ${join(positions)}`;
	const from = level.keys || level.restrict !== undefined ? p.keyed : p.from;
	return sql`SELECT ${join(select)} FROM ${from} WHERE ${where}${group}${tail(level, groupBy.length)}`;
}
