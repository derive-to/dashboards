import type { TileAnswer } from "@derive-to/dashboards-core";
import { isTotal } from "../format";
import { type OpenedMark, samePlace } from "./props";
import { rowEntry } from "./state";

// The marks beside the one a drill is of, so a reader can go from one bar to the next without
// going back to the chart. They are the tile's own marks in the order the tile reads them: the
// order its renderer says (a bar tile ranks its bars, whatever order the answer came in), or,
// where it says none, the answer's rows in their own order.

type Answer = Pick<TileAnswer, "rows" | "drill">;

/** A tile's marks where its renderer says no order: every row that opens, but a total, in the answer's order. */
export function marksIn(answer: Answer, entry?: string): OpenedMark[] {
	return answer.rows.flatMap((row, place) =>
		rowEntry(answer.drill, place) === undefined || row.some((cell) => isTotal(cell))
			? []
			: [{ row: place, entry }],
	);
}

/** Whether a mark is of a line: that line, or any where either side names none. */
const ofLine = (mark: OpenedMark, entry: string | undefined) =>
	mark.entry === undefined || entry === undefined || mark.entry === entry;

/**
 * A tile's marks of one line, in the order the tile reads them: the order its renderer says,
 * or the answer's rows in their own where it says none. With no line named, every mark.
 */
export function lineMarks(a: {
	answer: Answer;
	entry?: string | undefined;
	/** The tile's marks in the order its renderer reads them, when it says. */
	order?: readonly OpenedMark[] | undefined;
}): readonly OpenedMark[] {
	const all = a.order ?? marksIn(a.answer, a.entry);
	return all.filter((one) => ofLine(one, a.entry));
}

/**
 * A mark's place among the marks beside it, of its own line: none where it is not one of its
 * tile's marks (a row of the period before), or the tile has no other.
 */
export function besideOf(a: {
	answer: Answer;
	mark: OpenedMark;
	order?: readonly OpenedMark[] | undefined;
}): { list: readonly OpenedMark[]; at: number } | undefined {
	const list = lineMarks({ answer: a.answer, entry: a.mark.entry, order: a.order });
	const at = list.findIndex((one) => samePlace(one.row, a.mark.row));
	return at === -1 || list.length < 2 ? undefined : { list, at };
}
