import { drawable } from "../data/clean";
import { ENGLISH, type Env, type Measure } from "../data/types";
import type { SceneNode } from "../scene/types";
import { MUTED, TYPE } from "../theme";
import type { BarRow } from "./bars";

// The rows of a ranked bar chart before any is drawn: cleaned, put in order, and the one the
// summary names.

/** A row's place in the order: rows with a value, then those with none, then Other. */
const rank = (row: BarRow) => (row.other === true ? 2 : row.value === null ? 1 : 0);

/** The rows in drawing order: by value unless given, Other last. */
export function ordered(rows: readonly BarRow[], sort: "value" | "given" | undefined): BarRow[] {
	const byValue = (a: BarRow, b: BarRow) =>
		sort === "given" ? 0 : (b.value ?? 0) - (a.value ?? 0);
	return rows
		.map((row, index) => ({ row, index }))
		.toSorted((a, b) => rank(a.row) - rank(b.row) || byValue(a.row, b.row) || a.index - b.index)
		.map(({ row }) => row);
}

/** The rows as they can be drawn: a value or a tick that is not a finite number is none. */
export function cleaned(rows: readonly BarRow[]): BarRow[] {
	return rows.map((row) => {
		const { against, ...rest } = row;
		const mark = against === undefined ? null : drawable(against);
		return { ...rest, value: drawable(row.value), ...(mark === null ? {} : { against: mark }) };
	});
}

/** The row with the highest value, said in the summary; nothing when no row has a value. */
export function highestOf(rows: readonly BarRow[], measure: Measure): string {
	const valued = rows.flatMap((row) => (row.value === null ? [] : [{ row, value: row.value }]));
	const [first] = valued.toSorted((a, b) => b.value - a.value);
	return first === undefined ? "" : ` Highest: ${first.row.label}, ${measure.text(first.value)}.`;
}

/** The line under the last row that says how many rows there was no room for, its middle at `y`. */
export function moreLine(left: number, at: { y: number; env: Env }): SceneNode[] {
	if (left <= 0) return [];
	const words = at.env.words ?? ENGLISH;
	return [
		{
			kind: "text",
			part: "more",
			x: 0,
			y: at.y,
			text: words.more(left),
			size: TYPE.tick,
			fill: MUTED,
			baseline: "middle",
		},
	];
}
