import { topAsWritten } from "../data/format";
import { keyOf, rankable } from "../data/rows";
import type { Measure } from "../data/types";
import { wordsOf } from "../data/words";
import { focusSaid, noValue, shownOf, summary } from "../describe";
import type { HoverStop, SceneNode } from "../scene/types";
import { type BarRow, inFocus, textOf } from "./bars-data";
import { type BarAt, colorOf } from "./bars-marks";
import { rowStop } from "./row-chart";

// What ranked bars say: the summary for a reader who cannot see them, and what a pointer finds
// on a row.

/** What a pointer finds on a row: its value, and what it is read against. */
export function stopOf(
	row: BarRow,
	slot: number,
	at: BarAt & { againstLabel: string | undefined; nodes: readonly SceneNode[] },
): HoverStop {
	const { measure, frame } = at;
	const read = (against: number) => {
		const value = measure.text(against);
		const what = at.againstLabel === undefined ? value : `${at.againstLabel} ${value}`;
		return { aside: wordsOf(at.env).versus(what) };
	};
	const items =
		row.value === null
			? []
			: [
					{
						key: "value",
						label: measure.label,
						value: textOf(row, row.value, measure),
						color: colorOf(row, at),
						x: at.x(row.value),
						y: frame.middle(slot),
						...(row.against === undefined ? {} : read(row.against)),
					},
				];
	return rowStop(row.label, { frame, slot, key: keyOf(row), items, nodes: at.nodes, env: at.env });
}

/**
 * The row with the highest value, as the values are written; nothing when the top two read
 * alike. Other is what was left over, not a row to rank: it is never the highest.
 */
function highestOf(rows: readonly BarRow[], measure: Measure): string | undefined {
	const valued = rankable(rows).flatMap((row) =>
		row.value === null ? [] : [{ row, value: row.value }],
	);
	const top = topAsWritten(valued, (one) => one.value, measure.text);
	return top === undefined
		? undefined
		: `Highest: ${top.row.label}, ${textOf(top.row, top.value, measure)}`;
}

/** What ranked bars' words are written with: the measure, and the rows in focus. */
export type Wording = { measure: Measure; focus: readonly string[] | undefined };

/** The chart in words: what it is of, how many rows, the highest, what is in focus, what has no value. */
export function describeBars(rows: readonly BarRow[], at: Wording & { shown: number }): string {
	const focused =
		at.focus === undefined ? [] : rows.filter((row) => inFocus(row, at.focus)).map((r) => r.label);
	return summary(
		[`Bar chart of ${at.measure.label}`, shownOf(rows.length, at.shown, "row")],
		[
			highestOf(rows, at.measure),
			focusSaid(focused),
			noValue(rows.filter((row) => row.value === null).length, "row"),
		],
	);
}
