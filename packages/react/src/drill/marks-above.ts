import type { ResultCell, ResultColumn, TileAnswer } from "@derive-to/dashboards-core";
import { exactDigits } from "../renderers/exact";
import { isLine, type OpenedMark, samePlace } from "./props";
import { lineMarks } from "./siblings";

// A tile's marks as a row of columns, for the top of its drill: the simplest picture of where
// one mark stands among the others. It stands in for the tile's own chart where that is too
// tall to draw again over the details (twenty bars lying down), and is the only picture a tile
// with no chart has (a table's rows, a number's trend). It is made from the tile's own answer:
// each mark's value in the line the drill is of, in the order the tile reads its marks.

type Answer = Pick<TileAnswer, "columns" | "rows" | "drill">;

/** One mark of the row: which it is, its row, its cell in the line, and that as a number, where it is one. */
export type MarkAbove = {
	mark: OpenedMark;
	row: readonly ResultCell[];
	cell: ResultCell;
	value: number | undefined;
};

/** A tile's marks of one line, the line they are of, and which of them a drill is of. */
export type MarksAbove = {
	line: ResultColumn;
	marks: readonly MarkAbove[];
	/** The place of the mark the drill is of; none for the whole tile's own step. */
	held: number | undefined;
};

/** More columns than this are each a pixel or two wide in the drill's column, and read as noise. */
const MOST = 160;

/** A cell as a number: itself, or an exact amount's digits read as one. Nothing for text or no value. */
function numberOf(cell: ResultCell | undefined): number | undefined {
	if (typeof cell === "number") return Number.isFinite(cell) ? cell : undefined;
	const digits = exactDigits(cell);
	const read = digits === undefined ? Number.NaN : Number(digits);
	return Number.isFinite(read) ? read : undefined;
}

/** The line a row of columns is of: the one named, or the answer's first where none is. */
function lineOf(answer: Answer, entry: string | undefined) {
	const at = answer.columns.findIndex((c) => isLine(c) && (entry === undefined || c.id === entry));
	const line = answer.columns[at];
	return line === undefined ? undefined : { at, line };
}

/** Whether the marks' values differ: a row of columns all one height says nothing of any of them. */
function differ(marks: readonly MarkAbove[]): boolean {
	const values = marks.flatMap((one) => (one.value === undefined ? [] : [one.value]));
	return values.length >= 2 && values.some((value) => value !== values[0]);
}

/**
 * A tile's marks as a row of columns: none where the tile has no line to read, where its marks
 * do not differ (one mark, or a list of records that each count one), or where they are more
 * than fit.
 */
export function marksAbove(a: {
	answer: Answer;
	/** The mark the drill is of; none for the whole tile's own step. */
	mark?: OpenedMark | undefined;
	/** The tile's marks in the order its renderer reads them, when it says. */
	order?: readonly OpenedMark[] | undefined;
}): MarksAbove | undefined {
	const entry = a.mark?.entry;
	const found = lineOf(a.answer, entry);
	if (found === undefined) return undefined;
	const marks = lineMarks({ answer: a.answer, entry, order: a.order }).flatMap(
		(mark): MarkAbove[] => {
			const row = typeof mark.row === "number" ? a.answer.rows[mark.row] : undefined;
			if (row === undefined) return [];
			const cell = row[found.at] ?? null;
			return [{ mark, row, cell, value: numberOf(cell) }];
		},
	);
	if (!differ(marks) || marks.length > MOST) return undefined;
	const { mark } = a;
	const held =
		mark === undefined ? -1 : marks.findIndex((one) => samePlace(one.mark.row, mark.row));
	return { line: found.line, marks, held: held === -1 ? undefined : held };
}

/** How long each mark's column is, as a share of the longest: the largest value from nothing is the whole. */
export function sizesOf(marks: readonly MarkAbove[]): number[] {
	const most = Math.max(0, ...marks.map((one) => Math.abs(one.value ?? 0)));
	return marks.map((one) => (most === 0 ? 0 : (Math.abs(one.value ?? 0) / most) * 100));
}
