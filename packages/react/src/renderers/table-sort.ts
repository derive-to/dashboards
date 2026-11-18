import { isMark, type ResultCell, type ResultColumn } from "@derive-to/dashboards-core";
import { plotValue } from "../format";
import { compareExact, exactDigits } from "./exact";
import { isSummary, isValue } from "./table-scale";

// A viewer's own order for a table's rows: a click on a column's header sorts by it. It is the
// viewer's, not the dashboard's: nothing is saved, and the answer's own order comes back with a
// third click. Rows that fold dimensions (Other, a total) are not among the rows sorted: they
// keep their places under them. A row with no value in the column is last either way.

/** The column a table is sorted by, and which way. */
export type Sort = { id: string; way: "ascending" | "descending" };

type Rows = readonly (readonly ResultCell[])[];

/**
 * Whether a table's rows can be sorted: every row that folds dimensions comes after every row
 * that does not. A table with a subtotal between its groups keeps the order it was given, since
 * sorting would part a subtotal from its rows.
 */
export function sortable(rows: Rows): boolean {
	const first = rows.findIndex((cells) => isSummary(cells));
	return first === -1 || rows.slice(first).every((cells) => isSummary(cells));
}

/**
 * The sort after a click on a column's header: values largest first and words A to Z, then the
 * other way round, then the answer's own order again.
 */
export function nextSort(sort: Sort | undefined, column: ResultColumn): Sort | undefined {
	const first = isValue(column) ? "descending" : "ascending";
	if (sort?.id !== column.id) return { id: column.id, way: first };
	if (sort.way !== first) return undefined;
	return { id: column.id, way: first === "ascending" ? "descending" : "ascending" };
}

/** Which of two numbers' cells is the larger: by their exact digits when both have them, else as floats. */
function compareNumbers(a: ResultCell, b: ResultCell): number {
	const [x, y] = [exactDigits(a), exactDigits(b)];
	if (x !== undefined && y !== undefined) return compareExact(x, y);
	return (plotValue(a) ?? 0) - (plotValue(b) ?? 0);
}

/** A cell as words to sort by: text as it is, yes after no, an exact value by its digits. */
function wordsOf(cell: ResultCell): string {
	if (typeof cell === "string") return cell;
	if (typeof cell === "number" || typeof cell === "boolean") return String(cell);
	return cell === null || isMark(cell) ? "" : cell.v;
}

/** How two cells of a column stand, smaller first: numbers by size, anything else as words in the reader's language. */
function comparer(column: ResultColumn, locale: string | undefined) {
	if (isValue(column)) return compareNumbers;
	// A time is written so that its text sorts as its instant does.
	if (column.type === "time")
		return (a: ResultCell, b: ResultCell) => (a === b ? 0 : wordsOf(a) < wordsOf(b) ? -1 : 1);
	const collator = new Intl.Collator(locale, { numeric: true, sensitivity: "base" });
	return (a: ResultCell, b: ResultCell) => collator.compare(wordsOf(a), wordsOf(b));
}

/**
 * The rows in a viewer's order: the same rows, those that fold dimensions where they were, the
 * rest by the column, a row with no value there last whichever way. Rows that stand alike keep
 * the answer's order. With no sort, or a table that cannot be sorted, the rows as given.
 */
export function sortRows(
	rows: Rows,
	columns: readonly ResultColumn[],
	how: { sort: Sort | undefined; locale?: string | undefined },
): Rows {
	const at = columns.findIndex((column) => column.id === how.sort?.id);
	const column = columns[at];
	if (how.sort === undefined || column === undefined || !sortable(rows)) return rows;
	const compare = comparer(column, how.locale);
	const turn = how.sort.way === "ascending" ? 1 : -1;
	const cellOf = (cells: readonly ResultCell[]) => cells[at] ?? null;
	const valued = rows.filter((cells) => !isSummary(cells) && cellOf(cells) !== null);
	const empty = rows.filter((cells) => !isSummary(cells) && cellOf(cells) === null);
	return [
		...valued.toSorted((a, b) => turn * compare(cellOf(a), cellOf(b))),
		...empty,
		...rows.filter((cells) => isSummary(cells)),
	];
}
