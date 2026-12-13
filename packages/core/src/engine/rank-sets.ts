import { aliasPart } from "../query/alias";
import { type Kept, limitedDimensions, rankQuery } from "../query/segments";
import type { WireQuery } from "../query/types";
import { readable } from "./context";
import { prepareTwoStep } from "./prepare";
import { readCounted } from "./read";
import { dimensionKey } from "./shape";
import { type Fragment, keyword, sql } from "./sql";
import type { SqlBase } from "./sql-pass";
import { rankSetsSql, type SetRank, setOf } from "./two-step";

/** A statement's parts that rank several dimensions at once. */
type Prepared = NonNullable<ReturnType<typeof prepareTwoStep>>;

/** How one limited dimension ranks, as `rankQuery` ranks it alone: by a measure, either way. */
type Plan = { index: number; limit: number; dir: "asc" | "desc"; measure: number };

const DIR = { asc: keyword("ASC NULLS LAST"), desc: keyword("DESC NULLS LAST") } as const;

/** Each limited dimension's ranking, when every one is by a measure (not a calc). */
function plans(query: WireQuery): Plan[] | undefined {
	const dims = query.dimensions ?? [];
	const out = limitedDimensions(query).map((index): Plan | undefined => {
		const dim = dims[index];
		const entry = dim?.rankBy ?? { by: "m1", dir: "desc" };
		const { kind, index: measure } = aliasPart(entry.by);
		const limit = dim?.limit ?? 0;
		const known = kind === "measure" && query.measures[measure] !== undefined;
		return known ? { index, limit, dir: entry.dir, measure } : undefined;
	});
	return out.every((p) => p !== undefined) ? out : undefined;
}

/**
 * The query the ranks read: the limited dimensions and the measure each ranks by, in order,
 * over the whole range, with the query's filters.
 */
function ranksQuery(one: WireQuery, query: WireQuery, ranks: readonly Plan[]): WireQuery {
	const measures = ranks.flatMap((r) => {
		const m = query.measures[r.measure];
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
 * a formula reads the earlier period (each ranking then reads its rows too, as `rankQuery`
 * keeps the comparison): then each is ranked alone.
 */
export async function keptBySets(
	base: SqlBase,
	query: WireQuery,
	span: Parameters<typeof prepareTwoStep>[2],
): Promise<{ kept: Kept; truncated: boolean } | undefined> {
	const ranks = plans(query);
	if (ranks === undefined || ranks.length < 2) return undefined;
	const one = rankQuery(query, ranks[0]?.index ?? 0);
	if (one.time?.compare !== undefined) return undefined;
	if (!readable(base.b.plan, query.source))
		return { kept: new Map(ranks.map((r) => [r.index, []])), truncated: false };
	const p = prepareTwoStep(base.b, ranksQuery(one, query, ranks), span, one);
	const statement = p === undefined ? undefined : rankStatement(p, ranks, base.input.maxRows);
	if (statement === undefined) return undefined;
	const rows = await readCounted(base, statement.body, statement.p.nan !== undefined);
	return keptOf(rows, ranks, base.input.maxRows, statement.p.keys);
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
	// Measure i of the ranks' query is the one dimension i ranks by.
	const orders = ranks.map((r, i): SetRank | undefined => {
		const order = p.measures[i]?.order;
		const { take } = counts(r.limit, cap);
		return order === undefined ? undefined : { order: sql`${order} ${DIR[r.dir]}`, take };
	});
	return orders.every((o) => o !== undefined) ? orders : undefined;
}

/** Each dimension's values in rank order, cut to what `rankQuery` keeps, from the set's rows. */
function keptOf(
	rows: readonly (readonly unknown[])[],
	ranks: readonly Plan[],
	cap: number | undefined,
	keys: Prepared["keys"],
): { kept: Kept; truncated: boolean } {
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
			return [r.index, own.slice(0, want).map((row) => dimensionKey(row[1 + i], i, keys[i]))];
		}),
	);
	return { kept, truncated };
}
