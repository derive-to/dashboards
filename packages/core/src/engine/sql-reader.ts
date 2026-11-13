import type { ReadSession } from "../types/source";
import { spanOf } from "./checks";
import type { Dialect } from "./dialect";
import { postgres } from "./postgres";
import { prepare } from "./prepare";
import { keptBySets } from "./rank-sets";
import type { Reader } from "./reader";
import { sqlBase } from "./sql-pass";
import { sqlReads } from "./sql-reads";
import { sqlRecords } from "./sql-records";

/**
 * Reads through one SQL session in a dialect: every source through its visibility relation,
 * the relations of one request built once and named in its receipt.
 */
export function sqlReader(session: ReadSession, dialect: Dialect = postgres): Reader {
	return {
		open(input, plan) {
			const base = sqlBase(input, plan, session, dialect);
			return {
				reads: (query, span) => sqlReads({ ...base, query, span, p: prepare(base.b, query, span) }),
				sources: () => [...base.b.relations.keys()].toSorted(),
				records: (ask) => sqlRecords(base, ask),
				// The ranks read the query's own range: `rankQuery` keeps it.
				keptBySets: (query) => keptBySets(base, query, spanOf(input, query)),
			};
		},
	};
}
