import type { ReadSession } from "../types/source";
import { spanOf } from "./checks";
import type { Dialect } from "./dialect";
import { postgres } from "./postgres";
import { keptBySets } from "./rank-sets";
import type { Reader } from "./reader";
import { sqlBase } from "./sql-pass";
import { sqlRecords } from "./sql-records";
import { readsOf, type SplitState } from "./sql-split";

/**
 * Reads through one SQL session in a dialect: every source through its visibility relation,
 * the relations of one request built once and named in its receipt. Under a split, a
 * segmented query's kept rows and Other's are read by one statement per level.
 */
export function sqlReader(
	session: ReadSession,
	dialect: Dialect = postgres,
	split?: SplitState,
): Reader {
	return {
		open(input, plan) {
			const base = sqlBase(input, plan, session, dialect);
			return {
				reads: (query, span) => readsOf(base, query, span, split),
				sources: () => [...base.b.relations.keys()].toSorted(),
				records: (ask) => sqlRecords(base, ask),
				// The ranks read the query's own range: `rankQuery` keeps it.
				keptBySets: (query) => keptBySets(base, query, spanOf(input, query)),
			};
		},
		split: (s) => sqlReader(session, dialect, { ...s, stash: new Map() }),
	};
}
