import type { WireQuery } from "./types";

/**
 * A fold of a query is the same query with one axis taken away, answered beside it in the same
 * read. The time fold is the query without its grain: each group over the whole range. Its
 * answer is defined as exactly that query's answer, so every law that holds an engine to the
 * oracle holds the fold too, and what a fold may read is what its query may: only the query
 * changes, never the access bound beside it.
 */

/** Whether a query also answers itself without its grain (`time.whole` with a grain). */
export const answersWhole = (query: WireQuery): boolean =>
	query.time?.whole === true && query.time.grain !== undefined;

/**
 * The query without its grain, over the same range: the rows a ranking reads, and the query
 * whose answer is `whole`. It has no `whole` of its own, which needs a grain.
 */
export function withoutGrain(query: WireQuery): WireQuery {
	if (query.time === undefined) return query;
	const { grain: _grain, whole: _whole, ...time } = query.time;
	return { ...query, time };
}
