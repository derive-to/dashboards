import type { ReadSession, Sql } from "../types/source";
import { spanOf } from "./checks";
import type { Dialect } from "./dialect";
import { postgres } from "./postgres";
import { keptBySets } from "./rank-sets";
import type { Reader } from "./reader";
import { sqlBase } from "./sql-pass";
import { sqlRecords } from "./sql-records";
import { readsOf, type SplitState } from "./sql-split";

const keyOf = (s: Sql): string =>
	JSON.stringify([s.text, s.params.map((p) => (p instanceof Uint8Array ? { bytes: [...p] } : p))]);

/** The sessions `once` made, so a split's reader shares its parent's. */
const ONCE = new WeakSet<ReadSession>();

/**
 * A session that runs each distinct statement once and answers a repeat with its rows: two
 * levels of one request can be the same statement (a total by bucket and the rows of a query
 * with no dimension; the uncut totals a cut's kept rows and its Other both read).
 */
function once(session: ReadSession): ReadSession {
	if (ONCE.has(session)) return session;
	const ran = new Map<string, ReturnType<ReadSession["run"]>>();
	const memo: ReadSession = {
		run: (s: Sql) => {
			const key = keyOf(s);
			const rows = ran.get(key) ?? session.run(s);
			ran.set(key, rows);
			return rows;
		},
	};
	ONCE.add(memo);
	return memo;
}

/**
 * Reads through one SQL session in a dialect: every source through its visibility relation,
 * the relations of one request built once and named in its receipt, each distinct statement
 * run once. Under a split, a segmented query's kept rows and Other's are read by one
 * statement per level.
 */
export function sqlReader(
	given: ReadSession,
	dialect: Dialect = postgres,
	split?: SplitState,
): Reader {
	const session = once(given);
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
