import type { Build } from "./build";
import type { MemberSql } from "./members";
import { type MeasureCols, merged, mergeOf, type Part } from "./numbers";
import { type Fragment, ident, join, keyword, sql } from "./sql";
import type { KeyCol, Level, Prepared } from "./statement";

/**
 * The first step of a two-step aggregate: the fact's rows grouped by the raw value of every key
 * (and the bucket), with each measure's parts and the rows counted. The second step folds each
 * value of a key that compares without case once per raw value, not once per row, and merges
 * the parts by the folded keys, so no statement reads the fact twice.
 */
export type Staged = {
	bucket?: Fragment;
	keys: readonly Fragment[];
	parts: readonly Fragment[];
	/** The row's period, grouped by in every level (`Prepared.period`). */
	period?: Fragment;
};

/** What a query's levels aggregate, before it is decided in how many steps. */
export type Parts = {
	measures: readonly MeasureCols[];
	nan: Part | undefined;
	bucket: Fragment | undefined;
};

type Rows = Pick<Prepared, "scope" | "from" | "where" | "bucketJoin" | "period">;

export const isCi = (m: MemberSql) => m.type === "string" && m.collation === "ci";

const step = (name: string) => ident("g", name);

/** A key of the second step, over the first step's raw value: folded when it compares without case. */
function secondKey(b: Build, m: MemberSql, i: number): KeyCol {
	const raw = step(`k${i}`);
	if (m.type !== "string") return { sql: raw, type: m.type };
	const value = b.dialect.binary(raw);
	if (!isCi(m)) return { sql: value, type: m.type };
	const folded = b.dialect.binary(b.dialect.fold(value));
	return { sql: folded, type: "string", label: sql`min(${value})` };
}

/** Each measure over the first step's columns `p0`, `p1`, ...: its parts merged. */
function mergedMeasures(measures: readonly MeasureCols[]): MeasureCols[] {
	let next = 0;
	return measures.map((m) => {
		const width = m.parts?.aggs.length ?? 0;
		const refs = Array.from({ length: width }, (_v, j) => step(`p${next + j}`));
		next += width;
		return merged(m, refs);
	});
}

/**
 * Every level in two steps, for keys that compare without case and measures that all have
 * parts: the representative of a folded group is still the least raw value by code point, as
 * the one-step join reads it.
 */
export function twoStep(b: Build, rows: Rows, dims: readonly MemberSql[], parts: Parts): Prepared {
	const aggs = parts.measures.flatMap((m) => (m.parts?.aggs ?? []).map((a) => a.agg));
	const { nan, bucket } = parts;
	const period = rows.period;
	return {
		...rows,
		...(period === undefined ? {} : { period: step("m") }),
		keyed: rows.from,
		keys: dims.map((m, i) => secondKey(b, m, i)),
		bucket: bucket === undefined ? undefined : step("b"),
		measures: mergedMeasures(parts.measures),
		count: sql`sum(${step("n")})`,
		nan: nan === undefined ? undefined : { ...nan, agg: mergeOf(nan, step(`p${aggs.length}`)) },
		staged: {
			...(period === undefined ? {} : { period }),
			...(bucket === undefined ? {} : { bucket }),
			keys: dims.map((m) => (m.type === "string" ? b.dialect.binary(m.sql) : m.sql)),
			parts: nan === undefined ? aggs : [...aggs, nan.agg],
		},
	};
}

/** One dimension among several ranked at once: the order of its groups, and how many to keep. */
export type SetRank = { order: Fragment; take: number };

/** The value GROUPING(k0, ..., kn-1) has in the set that groups by key `i` alone. */
export const setOf = (i: number, n: number): number => 2 ** n - 1 - 2 ** (n - 1 - i);

/**
 * Several dimensions ranked in one statement, each alone over the same rows: the first step
 * groups by every key's raw value, the second by one grouping set per key, and each set numbers
 * its groups in its own order (then by key) and keeps its first `take`. Rows are
 * [set][each key's shown value][each rank][NaN count over every group of every set].
 */
export function rankSetsSql(p: Prepared, staged: Staged, ranks: readonly SetRank[]): Fragment {
	const first = firstStep(p, staged, { bucket: false, keys: true });
	const keys = p.keys.map((k) => k.sql);
	const set = sql`GROUPING(${join(keys)})`;
	const byKeys = join(keys.map((k) => sql`${k} ASC NULLS LAST`));
	const numbered = ranks.map(
		(r, i) =>
			sql`row_number() OVER (PARTITION BY ${set} ORDER BY ${r.order}, ${byKeys}) AS ${ident(`r${i}`)}`,
	);
	const nan = p.nan === undefined ? [] : [mergeOf(p.nan, p.nan.agg, sql` OVER ()`)];
	const select = [
		sql`${set} AS ${ident("s")}`,
		...p.keys.map((k) => k.label ?? k.sql),
		...numbered,
		...nan,
	];
	const sets = join(keys.map((k) => sql`(${k})`));
	const grouped = sql`SELECT ${join(select)} FROM (${first}) AS ${ident("g")} GROUP BY GROUPING SETS (${sets})`;
	const keep = ranks.map(
		(r, i) =>
			sql`(${ident("s")} = ${keyword(String(setOf(i, keys.length)))} AND ${ident(`r${i}`)} <= ${keyword(String(r.take))})`,
	);
	return sql`SELECT * FROM (${grouped}) AS ${ident("r")} WHERE ${join(keep, sql` OR `)}`;
}

/** `GROUP BY 1, ..., n`, or nothing. */
export const positions = (n: number): Fragment =>
	n === 0
		? sql``
		: sql` GROUP BY ${join(Array.from({ length: n }, (_v, i) => keyword(String(i + 1))))}`;

/** The first step of a staged level: grouped by what the second step groups or restricts by. */
export function firstStep(p: Prepared, staged: Staged, level: Level): Fragment {
	const keys = level.keys || level.restrict !== undefined;
	const bucket = level.bucket ? staged.bucket : undefined;
	const named: [Fragment, string][] = [
		...(staged.period === undefined ? [] : [[staged.period, "m"] as [Fragment, string]]),
		...(bucket === undefined ? [] : [[bucket, "b"] as [Fragment, string]]),
		...(keys ? staged.keys.map((k, i): [Fragment, string] => [k, `k${i}`]) : []),
	];
	const select = [
		...named.map(([value, name]) => sql`${value} AS ${ident(name)}`),
		...staged.parts.map((part, j) => sql`${part} AS ${ident(`p${j}`)}`),
		sql`count(*) AS ${ident("n")}`,
	];
	const from = bucket === undefined ? p.from : sql`${p.from} ${p.bucketJoin ?? sql``}`;
	return sql`SELECT ${join(select)} FROM ${from} WHERE ${p.where}${positions(named.length)}`;
}
