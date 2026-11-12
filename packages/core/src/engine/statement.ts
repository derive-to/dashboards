import type { WireQuery } from "../query/types";
import type { Span } from "../time/range";
import type { Primitive } from "../types/primitives";
import { type Build, filterMembers, relation, type Scope, scopeFrom } from "./build";
import { filterSql, guardSql } from "./filter";
import type { ValueType } from "./leaf";
import { bound, type MeasureCols, measureCols, measureFilters, queryMeasures } from "./measure";
import { memberSql } from "./members";
import { type Fragment, ident, join, keyword, sql } from "./sql";
import { bucketSql, queryTime, rangeSql } from "./time";

type KeyCol = { sql: Fragment; type: ValueType; label?: Fragment };

/** What every level of one query shares: the fact scope, its WHERE, group keys and measures. */
export type Prepared = {
	/** The fact under its alias, with the joins the query's members need. */
	scope: Scope;
	from: Fragment;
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
	const keys = dims.map((id): KeyCol => {
		const m = memberSql(b, fact.scope, id);
		if (m.type !== "string") return { sql: m.sql, type: m.type };
		// Keys compare and order by code point, as the shape step does.
		if (m.collation !== "ci") return { sql: b.dialect.binary(m.sql), type: m.type };
		return {
			sql: b.dialect.binary(b.dialect.fold(m.sql)),
			type: "string",
			label: sql`min(${b.dialect.binary(m.sql)})`,
		};
	});
	return {
		scope: fact.scope,
		from: fact.from,
		where: and(where),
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
	return sql`SELECT ${join(select)} FROM ${p.from} WHERE ${where}${group}${tail(level, groupBy.length)}`;
}
