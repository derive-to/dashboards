import type { Build } from "./build";
import { refuseNaN } from "./nan";
import type { Level, OrderBy } from "./reader";
import { type Fragment, ident, join, keyword, sql } from "./sql";
import { groupedSql, type Prepared } from "./statement";

/**
 * One statement that reads a level of a query in the period asked and in its comparison
 * period (`Prepared.period`): `first` is the level the period asked reads, `second` the one
 * the comparison period reads, the same but for its order and cut. With `cover`, the second
 * period keeps only the groups the first period's rows have, the groups a comparison period
 * reads where the store narrows.
 */
export type PairAsk = { first: Level; second: Level; cover: boolean };

const DIR = { asc: keyword("ASC NULLS LAST"), desc: keyword("DESC NULLS LAST") } as const;

/** Where a level's grouped row has its columns: [period][bucket][keys][labels][measures]... */
function layoutOf(p: Prepared, level: Level) {
	const keyAt = 1 + (level.bucket && p.bucket !== undefined ? 1 : 0);
	const keys = level.keys ? p.keys.length : 0;
	const labels = level.keys ? p.keys.filter((k) => k.label !== undefined).length : 0;
	const measures = p.measures.reduce((n, m) => n + m.sql.length, 0);
	const totals = level.totals === true ? measures : 0;
	const width = keyAt + keys + labels + measures + totals + (p.nan === undefined ? 0 : 1);
	return { keyAt, keys, width };
}

/** Whether either period is cut, or the second covered: then each period numbers its rows. */
const numbers = (ask: PairAsk): boolean =>
	ask.cover || ask.first.take !== undefined || ask.second.take !== undefined;

/** The measures either order ranks by, in order of first use: the aggregates each row adds. */
const rankedMeasures = (ask: PairAsk): number[] =>
	numbers(ask)
		? [
				...new Set(
					[...(ask.first.order ?? []), ...(ask.second.order ?? [])].flatMap((o) =>
						"measure" in o.by ? [o.by.measure] : [],
					),
				),
			]
		: [];

/** The aggregate a measure ranks by. */
function rankOf(p: Prepared, measure: number): Fragment {
	const order = p.measures[measure]?.order;
	if (order === undefined) throw new TypeError("The database cannot rank by this measure.");
	return order;
}

/**
 * The columns a paired row has around the level's own: before it, `cv`, `r0` and `r1` when the
 * periods number their rows, then the period; after it, the measures they rank by.
 */
const pairedShape = (ask: PairAsk) => ({
	lead: numbers(ask) ? 4 : 1,
	tail: rankedMeasures(ask).length,
});

const col = (alias: string, i: number) => ident(alias, `c${i}`);

/** A period's numbering of its rows: in `order` over the named columns, else in any order. */
function numbered(order: readonly OrderBy[] | undefined, at: (o: OrderBy) => number, name: string) {
	const entries = (order ?? []).map((o) => sql`${col("w", at(o))} ${DIR[o.dir]}`);
	const by = entries.length === 0 ? sql`` : sql` ORDER BY ${join(entries)}`;
	return sql`row_number() OVER (PARTITION BY ${col("w", 0)}${by}) AS ${ident(name)}`;
}

/**
 * Each period's rows within its cut, the second's covered. Every arm reads a row number, so
 * Postgres keeps the test above the windows and never estimates the fact's rows by it.
 */
function kept(ask: PairAsk): Fragment {
	const arm = (n: number, take: number | undefined, extra: Fragment) => {
		const cut =
			take === undefined ? sql`` : sql` AND ${ident("y", `r${n}`)} <= ${keyword(String(take))}`;
		return sql`(${col("y", 0)} = ${keyword(String(n))}${cut}${extra})`;
	};
	const covered = ask.cover ? sql` AND ${ident("y", "cv")}` : sql``;
	return sql`${arm(0, ask.first.take, sql``)} OR ${arm(1, ask.second.take, covered)}`;
}

/** Without a cut: both periods' grouped rows, by period, then in the order both share. */
function plainSql(b: Build, p: Prepared, plain: Level, order: readonly OrderBy[]): Fragment {
	const { keyAt } = layoutOf(p, plain);
	const entries = order.map((o) => {
		const by =
			"dimension" in o.by ? keyword(String(keyAt + o.by.dimension + 1)) : rankOf(p, o.by.measure);
		return sql`${by} ${DIR[o.dir]}`;
	});
	return sql`${groupedSql(b, p, plain)} ORDER BY ${join([keyword("1"), ...entries])}`;
}

/**
 * The statement: the level's grouped rows of both periods, then, when either is cut, each
 * period's numbered in its own order and cut to its own `take`; with `cover`, a second-period
 * row only where its group is among the first period's kept rows. Rows are `pairedShape`'s
 * around the level's own columns, in period order, then each period's own.
 */
export function pairedSql(b: Build, p: Prepared, ask: PairAsk): Fragment {
	const { first } = ask;
	const plain: Level = {
		bucket: first.bucket,
		keys: first.keys,
		...(first.nonEmpty === true ? { nonEmpty: true } : {}),
		...(first.totals === true ? { totals: true } : {}),
	};
	// Uncut, both periods read the same level: the comparison's query differs only by its limit.
	if (!numbers(ask)) return plainSql(b, p, plain, first.order ?? []);
	const layout = layoutOf(p, plain);
	const measures = rankedMeasures(ask);
	const more = measures.map((i) => rankOf(p, i));
	const names = Array.from({ length: layout.width + more.length }, (_v, i) => ident(`c${i}`));
	const at = (o: OrderBy) =>
		"dimension" in o.by
			? layout.keyAt + o.by.dimension
			: layout.width + measures.indexOf(o.by.measure);
	const inner = sql`(${groupedSql(b, p, plain, more)}) AS ${ident("w")}(${join(names)})`;
	const ranks = [numbered(first.order, at, "r0"), numbered(ask.second.order, at, "r1")];
	const ranked = sql`SELECT ${join(ranks)}, ${ident("w")}.* FROM ${inner}`;
	const keys = Array.from({ length: layout.keys }, (_v, i) => col("x", layout.keyAt + i));
	const top =
		first.take === undefined
			? sql``
			: sql` AND ${ident("x", "r0")} <= ${keyword(String(first.take))}`;
	const over = keys.length === 0 ? sql` OVER ()` : sql` OVER (PARTITION BY ${join(keys)})`;
	const cv = ask.cover ? sql`bool_or(${col("x", 0)} = 0${top})${over}` : sql`TRUE`;
	const staged = sql`SELECT ${cv} AS ${ident("cv")}, ${ident("x")}.* FROM (${ranked}) AS ${ident("x")}`;
	const order = sql`${col("y", 0)}, CASE WHEN ${col("y", 0)} = 0 THEN ${ident("y", "r0")} ELSE ${ident("y", "r1")} END`;
	return sql`SELECT * FROM (${staged}) AS ${ident("y")} WHERE ${kept(ask)} ORDER BY ${order}`;
}

/**
 * Each period's rows of a paired statement, the period asked's (0) and its comparison's (1),
 * each without the columns the statement adds, after refusing a NaN either period's rows hold.
 * With `empty`, the level has no group but the period, and a period without rows has this one,
 * as the level's own statement would: of no rows, every column null.
 */
export function periodsOf(
	ask: PairAsk,
	rows: readonly (readonly unknown[])[],
	nan: number,
	empty: readonly unknown[] | undefined,
): [unknown[][], unknown[][]] {
	const { lead, tail } = pairedShape(ask);
	const own = rows.map((r) => r.slice(lead, r.length - tail));
	if (nan > 0) refuseNaN(own[0]?.at(-1));
	const of = (n: number) => own.filter((_r, i) => Number(rows[i]?.[lead - 1]) === n);
	const filled = (some: unknown[][]) =>
		empty !== undefined && some.length === 0 ? [[...empty]] : some;
	return [filled(of(0)), filled(of(1))];
}
