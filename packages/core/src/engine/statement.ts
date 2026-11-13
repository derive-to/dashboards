import type { Primitive } from "../types/primitives";
import type { Build, Scope } from "./build";
import type { ValueType } from "./leaf";
import { type MeasureCols, mergeOf, type Part, totalOf } from "./numbers";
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
	/** Each row also carries the measures over every group, before any LIMIT: the total. */
	totals?: boolean;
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

/** HAVING for an ungrouped level that must not invent a row, then ORDER BY and LIMIT. */
function tail(p: Prepared, level: Level, grouped: number): Fragment {
	const having = level.nonEmpty === true && grouped === 0 ? sql` HAVING ${p.count} > 0` : sql``;
	const order = level.order === undefined ? sql`` : sql` ORDER BY ${join(level.order)}`;
	const take = level.take === undefined ? sql`` : sql` LIMIT ${keyword(String(level.take))}`;
	return sql`${having}${order}${take}`;
}

/**
 * Columns after the measures: with `totals`, the measures over every group (windows, so before
 * any LIMIT); then the NaN count over every group.
 */
function extras(p: Prepared, level: Level): Fragment[] {
	return [
		...(level.totals === true ? p.measures.flatMap((m) => totalOf(m)) : []),
		...(p.nan === undefined ? [] : [mergeOf(p.nan, p.nan.agg, sql` OVER ()`)]),
	];
}

/** One level as a SELECT: [bucket][keys][labels][measure columns][totals][NaN], grouped as asked. */
export function levelSql(b: Build, p: Prepared, level: Level): Fragment {
	const groupBy = [
		...(level.bucket && p.bucket !== undefined ? [p.bucket] : []),
		...(level.keys ? p.keys.map((k) => k.sql) : []),
	];
	const labels = level.keys ? p.keys.flatMap((k) => (k.label === undefined ? [] : [k.label])) : [];
	const select = [...groupBy, ...labels, ...p.measures.flatMap((m) => m.sql), ...extras(p, level)];
	const restrict = level.restrict === undefined ? [] : [restrictSql(b, p, level.restrict)];
	const rest = sql`${positions(groupBy.length)}${tail(p, level, groupBy.length)}`;
	if (p.staged !== undefined) {
		const first = firstStep(p, p.staged, level);
		return sql`SELECT ${join(select)} FROM (${first}) AS ${ident("g")} WHERE ${and(restrict)}${rest}`;
	}
	const from = level.keys || level.restrict !== undefined ? p.keyed : p.from;
	return sql`SELECT ${join(select)} FROM ${from} WHERE ${and([p.where, ...restrict])}${rest}`;
}
