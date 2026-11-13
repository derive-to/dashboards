import type { PGlite } from "@electric-sql/pglite";
import * as fc from "fast-check";
import { session } from "../conformance/pglite";
import type { ReadSession, WireQuery } from "../src/index";

/**
 * A drawn query made one the engine reads with a split (`engine/sql-split.ts`): dimension `at`
 * cut to `limit` with Other, no other dimension keeping Other, and no limit of the query's
 * own. Undefined when the query has fewer than two dimensions, or none at `at`.
 */
function splitting(q: WireQuery, limit = 1, at = 0): WireQuery | undefined {
	const dims = q.dimensions ?? [];
	if (dims.length < 2 || at >= dims.length) return undefined;
	const { limit: _limit, other: _other, ...rest } = q;
	const dimensions = dims.map((d, i) => {
		const { other: _o, ...plain } = d;
		return i === at ? { ...plain, limit, other: true } : plain;
	});
	return { ...rest, dimensions };
}

/**
 * Drawn queries made to split, Other at any of their (two or three) dimensions, cut to a limit
 * of 1 up to `max`: a wider cut and a small cap let the kept rows crowd Other's out.
 */
export function splitQueries(query: fc.Arbitrary<WireQuery>, max = 1): fc.Arbitrary<WireQuery> {
	return fc
		.tuple(query, fc.integer({ min: 1, max }), fc.nat({ max: 2 }))
		.map(([q, limit, at]) => splitting(q, limit, at % Math.max(q.dimensions?.length ?? 1, 1)))
		.filter((q) => q !== undefined);
}

/** A session that counts the statements it runs. */
export function counting(db: PGlite): { session: ReadSession; count: () => number } {
	const inner = session(db);
	let ran = 0;
	return {
		session: {
			run: (statement) => {
				ran += 1;
				return inner.run(statement);
			},
		},
		count: () => ran,
	};
}
