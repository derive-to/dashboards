import { isMark, type ResultCell, type ResultColumn } from "@derive-to/dashboards-core";
import { isNumeric, isValue } from "../columns";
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

/**
 * A number's cell as a float, for a first comparison: past what a float holds it is infinite,
 * and a cell that is no number (a text that is none, a fold) is not a number here either.
 */
const floatOf = (cell: ResultCell): number => {
	if (typeof cell === "number") return cell;
	// A driver may hand a number over as its text.
	if (typeof cell === "string") return cell.trim() === "" ? Number.NaN : Number(cell);
	return cell !== null && typeof cell === "object" && "v" in cell ? Number(cell.v) : Number.NaN;
};

/** A cell as words to sort by: text as it is, yes after no, an exact value by its digits. */
function wordsOf(cell: ResultCell): string {
	if (typeof cell === "string") return cell;
	if (typeof cell === "number" || typeof cell === "boolean") return String(cell);
	return cell === null || isMark(cell) ? "" : cell.v;
}

/** How the rows at two places stand in a column, smaller first. */
type Compare = (a: number, b: number) => number;

/**
 * Numbers by size. Each cell is read as a float once, before the sort. Two that differ as
 * floats stand as their floats do, since a float never puts a larger decimal below a smaller
 * one; two a float cannot tell apart are told apart by their digits, an exact amount's own
 * and a float's as it is written.
 */
function byNumber(cells: readonly ResultCell[], floats: readonly number[]): Compare {
	return (a, b) => {
		const [p, q] = [floats[a] ?? 0, floats[b] ?? 0];
		if (p !== q) return p < q ? -1 : 1;
		// Two floats that are equal are equal: only an exact amount has digits a float lost.
		if (typeof cells[a] === "number" && typeof cells[b] === "number") return 0;
		const [x, y] = [digitsOf(cells[a]), digitsOf(cells[b])];
		return x !== undefined && y !== undefined ? compareExact(x, y) : 0;
	};
}

/**
 * How the rows stand in a column of words, smaller first, from the column's cell of each row
 * by its place: a time by its text, which is written to sort as its instant does, and
 * anything else as words in the reader's language.
 */
function byWords(column: ResultColumn, cells: readonly ResultCell[], locale?: string): Compare {
	const words = cells.map((cell) => wordsOf(cell));
	if (column.type === "time")
		return (a, b) => (words[a] === words[b] ? 0 : (words[a] ?? "") < (words[b] ?? "") ? -1 : 1);
	const collator = new Intl.Collator(locale, { numeric: true, sensitivity: "base" });
	return (a, b) => collator.compare(words[a] ?? "", words[b] ?? "");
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
	const cells = rows.map((row) => row[at] ?? null);
	// Numbers by size: a value, and a group that is a number, so -10 is under -5.
	const floats = isNumeric(column) ? cells.map((cell) => floatOf(cell)) : undefined;
	const compare =
		floats === undefined ? byWords(column, cells, how.locale) : byNumber(cells, floats);
	// A cell with no value has no place among the others, nor has one that is no number in a column of numbers.
	const valued = (place: number) =>
		cells[place] !== null && !(floats !== undefined && Number.isNaN(floats[place]));
	const turn = how.sort.way === "ascending" ? 1 : -1;
	const folds = all.filter((place) => isSummary(rows[place] ?? []));
	const plain = all.filter((place) => !isSummary(rows[place] ?? []));
	return [
		...plain.filter((place) => valued(place)).toSorted((a, b) => turn * compare(a, b)),
		...plain.filter((place) => !valued(place)),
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
