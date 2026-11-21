import type { z } from "zod";
import type { WireQuery } from "../query/types";

export const LISTS = [
	["measures", "m"],
	["dimensions", "d"],
	["calc", "c"],
] as const;

/**
 * Each entry's id is its position from 1 (the second dimension is d2): the engine, a drill and
 * an answer's columns all read entries by it, so a query has one id space. References to the
 * ids are checked with the rest of the query's closure.
 */
export function checkPositions(query: WireQuery, ctx: z.RefinementCtx): void {
	for (const [key, prefix] of LISTS)
		for (const [i, entry] of (query[key] ?? []).entries()) {
			const want = `${prefix}${i + 1}`;
			if (entry.id !== want)
				ctx.addIssue({
					code: "custom",
					path: [key, i, "id"],
					message: `Entry ${i + 1} of ${key} is "${want}", not "${entry.id}": an id is its entry's position from 1.`,
				});
		}
}
