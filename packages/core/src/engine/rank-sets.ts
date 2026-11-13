import { aliasPart } from "../query/alias";
import { type Kept, limitedDimensions, rankQuery } from "../query/segments";
import type { Cell, WireQuery } from "../query/types";
import { type Base, passFor, readable } from "./context";
import { prepareTwoStep } from "./prepare";
import { read, refuseNaN } from "./read";
import { type Fragment, keyword, sql } from "./sql";
import type { Prepared } from "./statement";
import { rankSetsSql, type SetRank, setOf } from "./two-step";

type Dimension = NonNullable<WireQuery["dimensions"]>[number];
type Entry = NonNullable<WireQuery["order"]>[number];

/** How one limited dimension ranks, as `rankQuery` ranks it alone: by a measure or by itself. */
type Plan = { index: number; limit: number; entry: Entry; measure?: number };

const DIR = { asc: keyword("ASC NULLS LAST"), desc: keyword("DESC NULLS LAST") } as const;

/** Each limited dimension's ranking, when every one is by a measure or by its own value. */
function plans(query: WireQuery): Plan[] | undefined {
	const dims = query.dimensions ?? [];
	const out = limitedDimensions(query).map((index): Plan | undefined => {
		const dim = dims[index] as Dimension;
		const entry = dim.rankBy ?? { by: "m1", dir: "desc" };
		const { kind, index: at } = aliasPart(entry.by);
		const limit = dim.limit ?? 0;
		if (kind === "measure") return { index, limit, entry, measure: at };
		return kind === "dimension" && at === 0 ? { index, limit, entry } : undefined;
	});
	return out.every((p) => p !== undefined) ? out : undefined;
}

/**
 * The query the ranks read: the limited dimensions, the measures they rank by (one per
 * dimension that ranks by a measure, in order), over the whole range, with the query's filters.
 */
function ranksQuery(query: WireQuery, ranks: readonly Plan[]): WireQuery {
	const one = rankQuery(query, ranks[0]?.index ?? 0);
	const measures = ranks.flatMap((r) => {
		const m = r.measure === undefined ? undefined : query.measures[r.measure];
		return m === undefined ? [] : [m];
	});
	return {
		...one,
		measures: measures.map((m, j) => ({ ...m, id: `m${j + 1}` as const })),
		dimensions: ranks.map((r, i) => ({
			id: `d${i + 1}` as const,
			member: query.dimensions?.[r.index]?.member ?? "",
		})),
	};
}

/** How many groups `rankQuery` reads for a dimension, and how many it keeps: its limit and one more. */
function counts(limit: number, cap: number | undefined) {
	const want = Math.min(limit + 1, cap ?? Infinity);
	return { want, take: want + 1 };
}

/**
 * Every limited dimension's kept values in one statement, as `rankQuery` ranks each alone (by
 * its own ranking, over the whole range, one more than its limit), with grouping sets: one read
 * of the fact for all of them, not one statement each. Undefined when one ranks by a calc or by
 * a measure the database cannot rank by (an average, ratio, distinct count or percentile), or
 * the query compares periods (each ranking would also read the earlier period's rows): then
 * each is ranked alone.
 */
export async function keptBySets(
	base: Base,
	query: WireQuery,
): Promise<{ kept: Kept; truncated: boolean } | undefined> {
	const ranks = plans(query);
	if (ranks === undefined || ranks.length < 2 || query.time?.compare !== undefined)
		return undefined;
	if (!readable(base.b.plan, query.source))
		return { kept: new Map(ranks.map((r) => [r.index, []])), truncated: false };
	const shape = ranksQuery(query, ranks);
	const pass = passFor(base, shape);
	const p = prepareTwoStep(base.b, shape, pass.span, rankQuery(query, ranks[0]?.index ?? 0));
	const statement = p === undefined ? undefined : rankStatement(p, ranks, base.input.maxRows);
	if (statement === undefined) return undefined;
	const rows = await read({ ...pass, p: statement.p }, statement.body);
	return keptOf(rows, ranks, statement.p.nan !== undefined, base.input.maxRows);
}

/** The ranking statement, when every dimension's ranking can be written in it. */
function rankStatement(
	p: Prepared,
	ranks: readonly Plan[],
	cap: number | undefined,
): { p: Prepared; body: Fragment } | undefined {
	const orders = setRanks(p, ranks, cap);
	return p.staged === undefined || orders === undefined
		? undefined
		: { p, body: rankSetsSql(p, p.staged, orders) };
}

/** Each dimension's ORDER BY and how many groups it reads; undefined when one cannot rank here. */
function setRanks(
	p: Prepared,
	ranks: readonly Plan[],
	cap: number | undefined,
): SetRank[] | undefined {
	let next = 0;
	const orders = ranks.map((r, i): SetRank | undefined => {
		const { take } = counts(r.limit, cap);
		const dir = DIR[r.entry.dir];
		if (r.measure === undefined) return { order: sql`${p.keys[i]?.sql ?? sql`NULL`} ${dir}`, take };
		const order = p.measures[next]?.order;
		next += 1;
		return order === undefined ? undefined : { order: sql`${order} ${dir}`, take };
	});
	return orders.every((o) => o !== undefined) ? orders : undefined;
}

/** Each dimension's values in rank order, cut to what `rankQuery` keeps, from the set's rows. */
function keptOf(
	rows: readonly (readonly unknown[])[],
	ranks: readonly Plan[],
	nan: boolean,
	cap: number | undefined,
): { kept: Kept; truncated: boolean } {
	if (nan) refuseNaN(rows[0]?.at(-1));
	const n = ranks.length;
	let truncated = false;
	const kept = new Map(
		ranks.map((r, i) => {
			const own = rows
				.filter((row) => Number(row[0]) === setOf(i, n))
				.toSorted((a, b) => Number(a[1 + n + i]) - Number(b[1 + n + i]));
			const { want } = counts(r.limit, cap);
			// As `rankQuery` is cut: past the cap only when its limit and one more is past it too.
			truncated ||= cap !== undefined && own.length > cap && r.limit + 1 > cap;
			return [r.index, own.slice(0, want).map((row) => (row[1 + i] ?? null) as Cell)];
		}),
	);
	return { kept, truncated };
}
