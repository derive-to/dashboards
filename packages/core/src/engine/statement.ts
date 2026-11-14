import type { Build, Scope } from "./build";
import type { ValueType } from "./leaf";
import { type MeasureCols, mergeOf, type Part, windowOf } from "./numbers";
import type { Level, OrderBy } from "./reader";
import { seriesCols, seriesKeys, seriesSql } from "./series";
import { type Fragment, ident, join, keyword, sql } from "./sql";
import { firstStep, positions, type Staged } from "./two-step";

export type KeyCol = { sql: Fragment; type: ValueType; label?: Fragment; join?: Fragment };

/**
 * What every level of one query shares (`prepare.ts`): the fact scope, its WHERE, group keys
 * and measures. With `staged`, every level aggregates in two steps (`two-step.ts`), and keys,
 * bucket, measures, count and NaN count are written over the first step's columns.
 */
export type Prepared = {
	/** The fact under its alias, with the joins the query's members need. */
	scope: Scope;
	from: Fragment;
	/** What a level that reads the bucket joins to `from`: the instant only its bucket reads. */
	bucketJoin?: Fragment;
	/** `from` and what the keys read: the fold of each value of a key that compares without case. */
	keyed: Fragment;
	where: Fragment;
	keys: readonly KeyCol[];
	bucket: Fragment | undefined;
	measures: readonly MeasureCols[];
	/** The rows of a group. */
	count: Fragment;
	/** NaN in any decimal column the measures read, counted, when they read one. */
	nan: Part | undefined;
	staged: Staged | undefined;
	/**
	 * Each row's period, 0 or 1, when one statement reads a query's two periods
	 * (`sql-periods.ts`): every level groups by it first, and a total is per period.
	 */
	period?: Fragment;
};

const and = (parts: readonly Fragment[]) =>
	parts.length === 0 ? sql`TRUE` : join(parts, sql` AND `);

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

export type { Level };

const DIR = { asc: keyword("ASC NULLS LAST"), desc: keyword("DESC NULLS LAST") } as const;

/** An order entry as SQL: a group key by its position, a measure by the aggregate it ranks by. */
function orderSql(p: Prepared, entry: OrderBy): Fragment {
	if ("dimension" in entry.by)
		return sql`${keyword(String(entry.by.dimension + 1))} ${DIR[entry.dir]}`;
	const order = p.measures[entry.by.measure]?.order;
	if (order === undefined) throw new TypeError("The database cannot rank by this measure.");
	return sql`${order} ${DIR[entry.dir]}`;
}

/** HAVING for an ungrouped level that must not invent a row, then ORDER BY and LIMIT. */
function tail(p: Prepared, level: Level, grouped: number): Fragment {
	const having = level.nonEmpty === true && grouped === 0 ? sql` HAVING ${p.count} > 0` : sql``;
	const entries = level.order?.map((entry) => orderSql(p, entry));
	const order = entries === undefined ? sql`` : sql` ORDER BY ${join(entries)}`;
	const take = level.take === undefined ? sql`` : sql` LIMIT ${keyword(String(level.take))}`;
	return sql`${having}${order}${take}`;
}

/** A window over every group of the row's period: of every group, when there is one period. */
const overPeriod = (p: Prepared): Fragment =>
	p.period === undefined ? sql` OVER ()` : sql` OVER (PARTITION BY ${p.period})`;

/**
 * Columns after the measures: a series' groups (`seriesCols`); with `totals`, the measures over
 * every group (windows, so before any LIMIT); then the NaN count over every group.
 */
function extras(p: Prepared, level: Level): Fragment[] {
	return [
		...(level.series === undefined ? [] : seriesCols(p)),
		...(level.totals === true ? p.measures.flatMap((m) => windowOf(m, overPeriod(p)).sql) : []),
		...(p.nan === undefined ? [] : [mergeOf(p.nan, p.nan.agg, sql` OVER ()`)]),
	];
}

/** `from`, and the instant the bucket reads when the level reads the bucket. */
const fromOf = (p: Prepared, level: Level, from: Fragment): Fragment =>
	level.bucket && p.bucketJoin !== undefined ? sql`${from} ${p.bucketJoin}` : from;

/**
 * One level as a SELECT: [bucket][keys][labels][measure columns][series][totals][NaN], grouped
 * as asked; a series' rows are led by their group's rank and cut to its first groups.
 */
export function levelSql(b: Build, p: Prepared, level: Level): Fragment {
	const body = groupedSql(b, p, level);
	return level.series === undefined ? body : seriesSql(p, level.series, body);
}

/** What a level groups by: the period, the bucket, then the keys, as each is read. */
const groupByOf = (p: Prepared, level: Level): Fragment[] => [
	...(p.period === undefined ? [] : [p.period]),
	...(level.bucket && p.bucket !== undefined ? [p.bucket] : []),
	...(level.keys ? p.keys.map((k) => k.sql) : []),
];

/** A level's grouped SELECT, without a series' ranking; `more` columns end each row. */
export function groupedSql(
	b: Build,
	p: Prepared,
	level: Level,
	more: readonly Fragment[] = [],
): Fragment {
	const groupBy = groupByOf(p, level);
	const labels = level.keys ? p.keys.flatMap((k) => (k.label === undefined ? [] : [k.label])) : [];
	const grouping = level.series === undefined ? groupBy : seriesKeys(groupBy, p.keys.length);
	const measures = p.measures.flatMap((m) => m.sql);
	const select = [...grouping, ...labels, ...measures, ...extras(p, level), ...more];
	const restrict = level.restrict === undefined ? [] : [restrictSql(b, p, level.restrict)];
	const rest = sql`${positions(groupBy.length)}${tail(p, level, groupBy.length)}`;
	if (p.staged !== undefined) {
		const first = firstStep(p, p.staged, level);
		return sql`SELECT ${join(select)} FROM (${first}) AS ${ident("g")} WHERE ${and(restrict)}${rest}`;
	}
	const from = fromOf(p, level, level.keys || level.restrict !== undefined ? p.keyed : p.from);
	return sql`SELECT ${join(select)} FROM ${from} WHERE ${and([p.where, ...restrict])}${rest}`;
}
