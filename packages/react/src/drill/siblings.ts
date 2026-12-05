import type { TileAnswer } from "@derive-to/dashboards-core";
import { isTotal } from "../format";
import { type OpenedMark, samePlace } from "./props";
import { rowEntry } from "./state";

// The marks beside the one a drill is of, so a reader can go from one bar to the next without
// going back to the chart. They are the tile's own marks in the order the tile reads them: the
// order its renderer says (a bar tile ranks its bars, whatever order the answer came in), or,
// where it says none, the answer's rows in their own order. A tile over time and the whole
// (`time.whole`) may draw the whole's rows, each group over the range with its weeks beside it
// (a table); its marks are then those rows, not its buckets.

type Answer = Pick<TileAnswer, "rows" | "drill" | "whole">;

/** A tile's marks where its renderer says no order: every row that opens, but a total, in the answer's order. */
export function marksIn(answer: Answer, entry?: string): OpenedMark[] {
	return answer.rows.flatMap((row, place) =>
		rowEntry(answer.drill, place) === undefined || row.some((cell) => isTotal(cell))
			? []
			: [{ row: place, entry }],
	);
}

/** The same of the whole's rows (`whole.rows`): each group over the whole range, placed as a row of the whole. */
function wholeMarks(answer: Answer, entry?: string): OpenedMark[] {
	return (answer.whole?.rows ?? []).flatMap((row, place) =>
		rowEntry(answer.drill?.whole, place) === undefined || row.some((cell) => isTotal(cell))
			? []
			: [{ row: { whole: place }, entry }],
	);
}

/**
 * A tile's marks where its renderer says no order, for the mark a drill is of. A mark that is
 * a row is among the rows. Any other (a row of the whole, none for the whole tile's own step)
 * is of a tile read as its whole where the whole has several rows, as a table draws it, each
 * group over the range; where the whole is a single row the tile's marks are its rows, as a
 * number's weeks are, and the headline that row is opens beside none of them.
 */
function unordered(
	answer: Answer,
	at: { entry?: string | undefined; mark?: OpenedMark | undefined },
) {
	if (typeof at.mark?.row === "number") return marksIn(answer, at.entry);
	const whole = wholeMarks(answer, at.entry);
	return whole.length > 1 ? whole : marksIn(answer, at.entry);
}

/** Whether a mark is of a line: that line, or any where either side names none. */
const ofLine = (mark: OpenedMark, entry: string | undefined) =>
	mark.entry === undefined || entry === undefined || mark.entry === entry;

/**
 * A tile's marks of one line, in the order the tile reads them: the order its renderer says,
 * or the answer's rows (its whole's, for a tile read as its whole) in their own where it says
 * none. With no line named, every mark.
 */
export function lineMarks(a: {
	answer: Answer;
	entry?: string | undefined;
	/** The mark the drill is of; none for the whole tile's own step. */
	mark?: OpenedMark | undefined;
	/** The tile's marks in the order its renderer reads them, when it says. */
	order?: readonly OpenedMark[] | undefined;
}): readonly OpenedMark[] {
	const all = a.order ?? unordered(a.answer, a);
	// A renderer may read one mark twice (a bar's segment and its legend row): each place counts once.
	const seen = new Set<string>();
	return all.filter((one) => {
		if (!ofLine(one, a.entry)) return false;
		const key = JSON.stringify([one.row, a.entry === undefined ? one.entry : undefined]);
		if (seen.has(key)) return false;
		seen.add(key);
		return true;
	});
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
	const list = lineMarks({ answer: a.answer, entry: a.mark.entry, mark: a.mark, order: a.order });
	const at = list.findIndex((one) => samePlace(one.row, a.mark.row));
	return at === -1 || list.length < 2 ? undefined : { list, at };
}
