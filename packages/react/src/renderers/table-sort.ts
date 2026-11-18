import { isMark, type ResultCell, type ResultColumn } from "@derive-to/dashboards-core";
import { isValue } from "../columns";
import { compareExact, digitsOf } from "./exact";
import { isSummary } from "./table-scale";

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

/** A number's cell as a float, for a first comparison: past what a float holds it is infinite. */
const floatOf = (cell: ResultCell): number => {
	if (typeof cell === "number") return cell;
	return cell !== null && typeof cell === "object" && "v" in cell ? Number(cell.v) : 0;
};

/**
 * Which of two numbers' cells is the larger. Two that differ as floats stand as their floats
 * do, since a float never puts a larger decimal below a smaller one; two a float cannot tell
 * apart are told apart by their digits, an exact amount's own and a float's as it is written.
 */
function compareNumbers(a: ResultCell, b: ResultCell): number {
	const [p, q] = [floatOf(a), floatOf(b)];
	if (p !== q) return p < q ? -1 : 1;
	const [x, y] = [digitsOf(a), digitsOf(b)];
	return x !== undefined && y !== undefined ? compareExact(x, y) : 0;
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
 * The rows in a viewer's order, each named by its place in the answer: those that fold
 * dimensions where they were, the rest by the column, a row with no value there last whichever
 * way. Rows that stand alike keep the answer's order. With no sort, or a table that cannot be
 * sorted, the answer's own order. A place names one row, so two rows that read alike stay two.
 */
export function orderOf(
	rows: Rows,
	columns: readonly ResultColumn[],
	how: { sort: Sort | undefined; locale?: string | undefined },
): readonly number[] {
	const all = rows.map((_, place) => place);
	const at = columns.findIndex((column) => column.id === how.sort?.id);
	const column = columns[at];
	if (how.sort === undefined || column === undefined || !sortable(rows)) return all;
	const compare = comparer(column, how.locale);
	const turn = how.sort.way === "ascending" ? 1 : -1;
	const cellAt = (place: number) => rows[place]?.[at] ?? null;
	const folds = all.filter((place) => isSummary(rows[place] ?? []));
	const plain = all.filter((place) => !isSummary(rows[place] ?? []));
	return [
		...plain
			.filter((place) => cellAt(place) !== null)
			.toSorted((a, b) => turn * compare(cellAt(a), cellAt(b))),
		...plain.filter((place) => cellAt(place) === null),
		...folds,
	];
}

/** The rows in a viewer's order (`orderOf`); the rows as given when that is the answer's own. */
export function sortRows(
	rows: Rows,
	columns: readonly ResultColumn[],
	how: { sort: Sort | undefined; locale?: string | undefined },
): Rows {
	const order = orderOf(rows, columns, how);
	if (order.every((place, i) => place === i)) return rows;
	return order.flatMap((place) => {
		const cells = rows[place];
		return cells === undefined ? [] : [cells];
	});
}
