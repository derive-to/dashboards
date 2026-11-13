import type { WireQuery } from "../src/index";

/**
 * A drawn query made one the engine reads with a split (`engine/sql-split.ts`): its first
 * dimension cut to `limit` with Other, no other dimension keeping Other, and no limit of the
 * query's own. Undefined when the query has fewer than two dimensions.
 */
export function splitting(q: WireQuery, limit = 1): WireQuery | undefined {
	if ((q.dimensions ?? []).length < 2) return undefined;
	const { limit: _limit, other: _other, ...rest } = q;
	const dimensions = (q.dimensions ?? []).map((d, i) => {
		const { other: _o, ...plain } = d;
		return i === 0 ? { ...plain, limit, other: true } : plain;
	});
	return { ...rest, dimensions };
}
