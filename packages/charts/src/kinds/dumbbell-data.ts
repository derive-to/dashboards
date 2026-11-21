import { drawable } from "../data/clean";
import { arrowed, changeWritten, movedAsWritten, type Points, type Written } from "../data/format";
import { type Named, ranked } from "../data/rows";
import type { Measure, Value, ValueIn } from "../data/types";

// The rows of a dumbbell before any is drawn: what a row is, cleaned, its change and which way
// that change reads as written, the order the rows are drawn in, and how the value now is
// written after the arrow that says which way it moved. The arrow, the colour, the sign of a
// change in points and the row named as moved most all read the way a row went from `changeAsWritten`.

export type DumbbellRow<V extends ValueIn = Value> = Named & {
	/** Where it was, and where it is now. */
	from: V;
	to: V;
	/** The rest of the rows, as one: it is put last and never named as having moved most. */
	other?: boolean;
};

/** How the rows are put in order: by the value now or the change, largest first, or as given. */
export type DumbbellSort = "value" | "change" | "given";

/** The rows as they can be drawn: an end that is not a finite number is missing. */
export const cleaned = (rows: readonly DumbbellRow<ValueIn>[]): DumbbellRow[] =>
	rows.map((row, i) => ({
		...row,
		from: drawable(row.from, "rows[#].from", i),
		to: drawable(row.to, "rows[#].to", i),
	}));

/** What a row's change is read by: the measure, and the host's way of writing points for a share. */
export type Says = {
	measure: Measure;
	/**
	 * How a change is written when the values are shares: "4 pts" for a size of 4, never signed.
	 * Without it a change is written as its two values ("78% → 88%"), never as a difference that
	 * reads as a share.
	 */
	points?: Points | undefined;
};

/** A row's change, from then to now; nothing when an end is missing. */
const changeOf = (row: DumbbellRow) =>
	row.from === null || row.to === null ? null : row.to - row.from;

/**
 * A row's change as it is written, with no sign, and which way it reads as having gone, by the
 * shared rule: a share's change in points when the host says how, and no text otherwise, as
 * its two values say it; any other measure moved the way its two values read. No way at all
 * when an end is missing. The arrow, the colour, the sign of a change in points and the row
 * named as moved most all go by this one `sign`.
 */
export function changeAsWritten(row: DumbbellRow, says: Says): Written {
	const { from, to } = row;
	if (from === null || to === null) return { text: undefined, sign: 0 };
	const { measure } = says;
	return changeWritten({ from, to }, measure, {
		points: says.points,
		own: () => ({ text: undefined, sign: movedAsWritten(from, to, measure.text) }),
	});
}

/**
 * The rows in drawing order: by the value now or by the change, largest first, rows with none
 * after them; or in the order given. Other is last either way.
 */
export const ordered = (rows: readonly DumbbellRow[], sort: DumbbellSort): DumbbellRow[] =>
	ranked(rows, {
		value: (row) => (sort === "value" ? row.to : changeOf(row)),
		given: sort === "given",
		last: (row) => row.other === true,
	});

/** Whether any row has a value to draw: a dot at either end. */
export const anyValue = (rows: readonly DumbbellRow[]) =>
	rows.some((row) => row.from !== null || row.to !== null);

/** How many rows have no value at either end (no dot at all), and how many lack one end (one dot). */
export const missingEnds = (rows: readonly DumbbellRow[]) => ({
	both: rows.filter((row) => row.from === null && row.to === null).length,
	one: rows.filter((row) => (row.from === null) !== (row.to === null)).length,
});

/**
 * The number beside the dot now: the arrow that says which way it moved as written, then its
 * value ("↑ 88%"); its value alone when it did not move.
 */
export const nowText = (row: DumbbellRow, to: number, says: Says) =>
	arrowed(changeAsWritten(row, says).sign, says.measure.text(to));
