import { readExact } from "../exact/stored";
import { type ReadColumn, readColumns } from "../model/storage";
import { readTime } from "../time/stored";
import { isUnread, type Unread } from "../value/stored";
import { OracleError, type OracleInput, type SourceRow } from "./data";
import { inRange, scopedRows } from "./facts";
import { comparisonQuery } from "./time-axis";

/** Whether a row's value of a column does not read as the column's storage. */
function unreadOn(input: OracleInput, row: SourceRow, c: ReadColumn): boolean {
	const raw = row.data[c.column];
	return c.kind === "time"
		? isUnread(readTime(c.storage, raw, input.calendar))
		: isUnread(readExact(raw, c.numeric.stored, c.numeric.scale));
}

/**
 * The values the answer leaves out because they do not read as their column's storage, by
 * column, those of no column left out. A time is counted over the rows the query reads without
 * its range (an unread time is in no range); an exact value over the rows it aggregates.
 */
export function unreadOf(input: OracleInput): Unread[] {
	const columns = readColumns(input.model, input.query, OracleError);
	if (columns.length === 0) return [];
	const scoped = scopedRows(input, false);
	const second = comparisonQuery(input);
	const previous = second && { ...input, query: second.query };
	const facts = scoped.filter(
		(row) => inRange(input, row) || (previous !== undefined && inRange(previous, row)),
	);
	const source = input.query.source;
	return columns.flatMap((c) => {
		const rows = c.kind === "time" ? scoped : facts;
		const count = rows.filter((row) => unreadOn(input, row, c)).length;
		return count === 0 ? [] : [{ source, column: c.column, count }];
	});
}
