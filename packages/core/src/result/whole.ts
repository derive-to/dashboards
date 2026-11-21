import { withoutGrain } from "../query/fold";
import type { WireQuery } from "../query/types";
import { roleOf } from "./columns";
import { type Levels, markedRows } from "./marks";
import type { Result, ResultColumn, ResultRows } from "./types";

/**
 * The one owner of the whole's layout. An answer to a query with `time.whole` holds, beside its
 * rows, the answer of the same query without its grain: its rows in the layout of the answer's
 * columns without the time column, groups then a dimension's Other then Other then totals, as
 * `markedRows` places them for that query.
 */

/** A whole as an answer carries it: marked as the rows of the query without its grain are. */
export function markedWhole(query: WireQuery, whole: Levels | undefined): ResultRows | undefined {
	return whole === undefined ? undefined : markedRows(withoutGrain(query), whole);
}

/**
 * An answer's whole as a table of its own: the answer's columns without the time column, and
 * the whole's rows. Undefined when the answer has no whole. The comparison's whole is in the
 * same columns: `wholeAnswer({ columns, whole: answer.compare?.whole })`.
 */
export function wholeAnswer(answer: {
	columns: Result["columns"];
	whole?: Result["whole"] | undefined;
}): { columns: readonly ResultColumn[]; rows: ResultRows } | undefined {
	if (answer.whole === undefined) return undefined;
	const columns = answer.columns.filter((c) => roleOf(c) !== "time");
	return { columns, rows: answer.whole.rows };
}
