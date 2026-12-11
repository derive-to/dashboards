/**
 * A query's lists of entries, each with the letter its entries' ids start with in the query
 * that runs: the second dimension is `d2`. Kept apart from the code that answers, so naming a
 * list here changes no answer and no cache's key.
 */
export const LISTS = [
	["measures", "m"],
	["dimensions", "d"],
	["calc", "c"],
] as const;
