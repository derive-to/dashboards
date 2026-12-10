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
/**
 * Every set of a result's rows in its own columns, to read one column across all of them: its
 * rows and the comparison's, and the whole's and the comparison's whole with the time column
 * they lack put back (as no value), so a dimension is at the same place in each.
 */
export function rowsInColumns(result: {
	columns: Result["columns"];
	rows: ResultRows;
	compare?: { rows: ResultRows; whole?: { rows: ResultRows } | undefined } | undefined;
	whole?: Result["whole"] | undefined;
}): ResultRows[] {
	const at = result.columns.findIndex((c) => roleOf(c) === "time");
	const aligned = (rows: ResultRows | undefined): ResultRows =>
		at === -1 || rows === undefined
			? (rows ?? [])
			: rows.map((row) => [...row.slice(0, at), null, ...row.slice(at)]);
	return [
		result.rows,
		result.compare?.rows ?? [],
		aligned(result.whole?.rows),
		aligned(result.compare?.whole?.rows),
	];
}

export function wholeAnswer(answer: {
	columns: Result["columns"];
	whole?: Result["whole"] | undefined;
}): { columns: readonly ResultColumn[]; rows: ResultRows } | undefined {
	if (answer.whole === undefined) return undefined;
	const columns = answer.columns.filter((c) => roleOf(c) !== "time");
	return { columns, rows: answer.whole.rows };
}
