import type { ReadSession, Sql } from "../types/source";
import { spanOf } from "./checks";
import type { Dialect } from "./dialect";
import type { Seen } from "./nan";
import { postgres } from "./postgres";
import { keptBySets } from "./rank-sets";
import type { Reader } from "./reader";
import { sqlBase } from "./sql-pass";
import { sqlRecords } from "./sql-records";
import { readsOf, type SplitState, splitState } from "./sql-split";
import { sqlUnread } from "./sql-unread";

const keyOf = (s: Sql): string =>
	JSON.stringify([s.text, s.params.map((p) => (p instanceof Uint8Array ? { bytes: [...p] } : p))]);

/**
 * A session that runs each distinct statement once and answers a repeat with its rows: two
 * levels of one request can be the same statement (a total by bucket and the rows of a query
 * with no dimension; the uncut totals a cut's kept rows and its Other both read).
 */
function once(session: ReadSession): ReadSession {
	const ran = new Map<string, ReturnType<ReadSession["run"]>>();
	return {
		...(session.concurrent === true ? { concurrent: true } : {}),
		run: (s: Sql) => {
			const key = keyOf(s);
			const rows = ran.get(key) ?? session.run(s);
			ran.set(key, rows);
			return rows;
		},
	};
}

/**
 * The reader on a session that already runs each statement once: a split's is its parent's,
 * and so is what its statements have seen of the stored values.
 */
function readerOn(session: ReadSession, dialect: Dialect, seen: Seen, split?: SplitState): Reader {
	return {
		...(session.concurrent === true ? { concurrent: true } : {}),
		open(input, plan) {
			const base = sqlBase(input, plan, { session, seen }, dialect);
			return {
				reads: (query, span) => readsOf(base, query, span, split),
				sources: () => [...base.b.relations.keys()].toSorted(),
				records: (ask) => sqlRecords(base, ask),
				unread: (query) => sqlUnread(base, query),
				// The ranks read the query's own range: `rankQuery` keeps it.
				keptBySets: (query) => keptBySets(base, query, spanOf(input, query)),
			};
		},
		split: (s) => readerOn(session, dialect, seen, splitState(s)),
	};
}

/**
 * Reads through one SQL session in a dialect: every source through its visibility relation,
 * the relations of one request built once and named in its receipt, each distinct statement
 * run once. Under a split, a segmented query's kept rows and Other's are read by one
 * statement per level, in the period asked and in its comparison period.
 */
export function sqlReader(given: ReadSession, dialect: Dialect = postgres): Reader {
	return readerOn(once(given), dialect, { unread: false });
}
