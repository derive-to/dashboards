import type { WireQuery } from "../query/types";
import { type Build, filterMembers, relation, scopeFrom } from "./build";
import { filterSql, guardSql } from "./filter";
import { bound, measureCols, measureFilters, queryMeasures } from "./measure";
import { type MemberSql, memberSql } from "./members";
import { nanPart } from "./numbers";
import { type Fragment, ident, join, sql } from "./sql";
import type { KeyCol, Prepared } from "./statement";
import { bucketSql, type InstantOnce, instantOnce, queryTime, rangeSql, type Span } from "./time";
import { isCi, type Parts, twoStep } from "./two-step";

type Rows = Pick<Prepared, "scope" | "from" | "where" | "bucketJoin" | "period"> & {
	at?: Fragment;
};

/**
 * Two spans read at once (`sql-periods.ts`), the period asked and its comparison period: they
 * share no instant, so each row is in one at most, and its period is 0 or 1 by which.
 */
export type Periods = readonly [Span, Span];

/** The span both periods lie in: what the bucket and the row's instant are computed over. */
const hullOf = ([a, b]: Periods): Span => ({
	from: Math.min(a.from, b.from),
	to: Math.max(a.to, b.to),
});

const and = (parts: readonly Fragment[]) =>
	parts.length === 0 ? sql`TRUE` : join(parts, sql` AND `);

/**
 * A key that compares without case, when a measure has no parts (a distinct count, a
 * percentile), is folded once per distinct value of the query's rows, not once per row: the
 * rows join those values and their folds. The values are grouped, so Postgres cannot pull the
 * fold up to every joined row, and fenced by OFFSET 0, so it cannot push a test on the fold down
 * below the grouping either.
 */
function keyCol(b: Build, m: MemberSql, rows: Rows, i: number): KeyCol {
	if (m.type !== "string") return { sql: m.sql, type: m.type };
	// Keys compare and order by code point, as the shape step does.
	const raw = b.dialect.binary(m.sql);
	if (!isCi(m)) return { sql: raw, type: m.type };
	const alias = `fold_k${i}`;
	const values = sql`SELECT ${raw} AS raw, ${b.dialect.fold(raw)} AS folded FROM ${rows.from} WHERE ${rows.where} GROUP BY 1 OFFSET 0`;
	return {
		sql: b.dialect.binary(ident(alias, "folded")),
		type: "string",
		label: sql`min(${raw})`,
		join: sql`LEFT JOIN (${values}) AS ${ident(alias)} ON ${ident(alias, "raw")} = ${raw}`,
	};
}

/**
 * The fact's rows the query reads: its scope with the joins its members need, and its WHERE.
 * With `periods`, the rows of either span, each with its period (`Prepared.period`).
 */
function factRows(b: Build, query: WireQuery, span: Span | undefined, periods?: Periods): Rows {
	const measures = queryMeasures(b, query);
	const filter = bound(query.filters);
	const members = [
		...(query.dimensions ?? []).map((d) => d.member),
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
	const once = instantOnce(b, query, time, periods === undefined ? span : hullOf(periods));
	const spans = periods ?? (span === undefined ? [] : [span]);
	const ranges = time === undefined ? [] : spans.map((s) => rangeSql(b, time, s, once?.at));
	const where = [
		...(filter === undefined ? [] : [filterSql(b, fact.scope, filter)]),
		...b.plan.guards.map((g) => guardSql(b, fact.scope, g)),
		...(ranges.length > 1 ? [sql`((${join(ranges, sql`) OR (`)}))`] : ranges),
	];
	const rows = { scope: fact.scope, where: and(where), ...instantJoin(fact.from, once) };
	const [first] = ranges;
	if (periods === undefined || first === undefined) return rows;
	// The row's period, as a column, so a window can partition by it: 0 in the first span.
	const mark = sql`SELECT CASE WHEN ${first} THEN 0 ELSE 1 END AS ${ident("m")}`;
	const from = sql`${rows.from} CROSS JOIN LATERAL (${mark}) AS ${ident("period")}`;
	return { ...rows, from, period: ident("period", "m") };
}

/** The row's instant joined to every level's rows, or, when no range reads it, to the bucket's. */
function instantJoin(from: Fragment, once: InstantOnce | undefined) {
	if (once === undefined) return { from };
	if (once.bucketOnly) return { from, at: once.at, bucketJoin: once.join };
	return { from: sql`${from} ${once.join}`, at: once.at };
}

function bucketOf(
	b: Build,
	query: WireQuery,
	rows: Rows,
	span: Span | undefined,
): Fragment | undefined {
	const time = queryTime(b, query);
	const grain = query.time?.grain;
	if (time === undefined || grain === undefined || span === undefined) return undefined;
	return bucketSql(b, time, { grain, span, at: rows.at });
}

/** Every level in one step: a key that compares without case joins its folds. */
function oneStep(b: Build, rows: Rows, dims: readonly MemberSql[], parts: Parts): Prepared {
	const keys = dims.map((m, i) => keyCol(b, m, rows, i));
	const folds = keys.flatMap((k) => (k.join === undefined ? [] : [k.join]));
	return {
		...rows,
		keyed: folds.length === 0 ? rows.from : sql`${rows.from} ${join(folds, sql` `)}`,
		keys,
		...parts,
		count: sql`count(*)`,
		staged: undefined,
	};
}

/**
 * The parts of a statement that ranks several dimensions at once (`rank-sets.ts`): always two
 * steps, so the second step's grouping sets name the first step's columns, never a parameter.
 * Undefined when a measure has no parts. The NaN count is of every measure `nanOf` reads.
 */
export function prepareTwoStep(
	b: Build,
	query: WireQuery,
	span: Span | undefined,
	nanOf: WireQuery,
): Prepared | undefined {
	const rows = factRows(b, query, span);
	const dims = (query.dimensions ?? []).map((d) => memberSql(b, rows.scope, d.member));
	const measures = queryMeasures(b, query).map((m) => measureCols(b, rows.scope, m.def, m.line));
	if (!measures.every((m) => m.parts !== undefined)) return undefined;
	const nan = nanPart(b, nanOf, rows.scope.alias);
	return twoStep(b, rows, dims, { measures, nan, bucket: undefined });
}

/**
 * What every level of a query shares. Keys that compare without case aggregate in two steps
 * when every measure merges over groups; with a distinct count or a percentile, in one step
 * through a fold join.
 */
export function prepare(
	b: Build,
	query: WireQuery,
	span: Span | undefined,
	periods?: Periods,
): Prepared {
	const rows = factRows(b, query, span, periods);
	const dims = (query.dimensions ?? []).map((d) => memberSql(b, rows.scope, d.member));
	const parts: Parts = {
		measures: queryMeasures(b, query).map((m) => measureCols(b, rows.scope, m.def, m.line)),
		nan: nanPart(b, query, rows.scope.alias),
		bucket: bucketOf(b, query, rows, periods === undefined ? span : hullOf(periods)),
	};
	const staged = dims.some((m) => isCi(m)) && parts.measures.every((m) => m.parts !== undefined);
	return staged ? twoStep(b, rows, dims, parts) : oneStep(b, rows, dims, parts);
}
