import { signed, topAsWritten } from "../data/format";
import { keyOf, rankable } from "../data/rows";
import { noValue, shownOf, summary, worthSaid } from "../describe";
import type { HoverItem, HoverStop, SceneNode } from "../scene/types";
import { changeAsWritten, type DumbbellRow, missingEnds, type Says } from "./dumbbell-data";
import { colorOf, type DumbbellAt } from "./dumbbell-marks";
import { rowStop } from "./row-chart";

// What a dumbbell says besides its marks: what a pointer finds on each row, and the summary that
// says what moved most. A change is said in points when the chart is told how (a share's change
// is points, not a share); otherwise its two values say it, so "+10%" is never written where ten
// points are meant. The host's points write a size; the dumbbell signs it the way the row went.

/** What the words of a dumbbell are made from: its measure, its points, and the names of its two ends. */
export type Wording = Says & {
	/** What the hollow dot is ("Last year") and what the filled dot is ("This year"). */
	fromLabel: string;
	toLabel: string;
};

/**
 * A row's change as it is written: "+4 pts" or "−4 pts", signed the way the row went, and no
 * sign where it reads as no change; nothing when an end is missing or the change is not
 * written in points.
 */
function signedPoints(row: DumbbellRow, says: Says): string | undefined {
	const { text, sign } = changeAsWritten(row, says);
	return text === undefined ? undefined : signed(sign, text);
}

/** Beside the value now: the change, when it is written. */
function asideOf(row: DumbbellRow, wording: Wording): { aside: string } | undefined {
	const aside = signedPoints(row, wording);
	return aside === undefined ? undefined : { aside };
}

/**
 * What a pointer finds on a row: an item for the value then, keyed `from`, and one for the value
 * now, keyed `to`, each when its end has a value; the change in points beside the value now.
 */
export function stopOf(
	row: DumbbellRow,
	slot: number,
	at: DumbbellAt & { nodes: readonly SceneNode[]; wording: Wording },
): HoverStop {
	const { frame, env, wording } = at;
	const color = colorOf(row, at);
	const y = frame.middle(slot);
	const item = (key: "from" | "to", label: string, value: number | null): HoverItem[] =>
		value === null
			? []
			: [{ key, label, value: wording.measure.text(value), color, x: at.x(value), y }];
	const now = item("to", wording.toLabel, row.to).map((it) => ({
		...it,
		...asideOf(row, wording),
	}));
	const items = [...item("from", wording.fromLabel, row.from), ...now];
	return rowStop(row.label, { frame, slot, key: keyOf(row), items, nodes: at.nodes, env });
}

/**
 * The row that moved furthest either way, by its change as written, among two rows or more with
 * both their ends, Other aside; none when the two furthest read alike. Only a row whose move
 * its own numbers show: one that reads as unchanged moved not at all.
 */
function movedMost(rows: readonly DumbbellRow[], says: Says) {
	const whole = rankable(rows).flatMap((row) =>
		row.from === null || row.to === null ? [] : [{ row, from: row.from, to: row.to }],
	);
	return topAsWritten(
		whole,
		(m) => Math.abs(m.to - m.from),
		says.measure.text,
		(m) => changeAsWritten(m.row, says).sign !== 0,
	);
}

/**
 * "Moved most: Fell, 90% to 60% (−30 pts), which is worse": whether it is better or worse said
 * as its colour says it; nothing when no row moved as written.
 */
function movedMostText(rows: readonly DumbbellRow[], wording: Wording): string | undefined {
	const { measure } = wording;
	const most = movedMost(rows, wording);
	if (most === undefined) return undefined;
	const change = signedPoints(most.row, wording);
	const points = change === undefined ? "" : ` (${change})`;
	const worth = worthSaid(changeAsWritten(most.row, wording).sign, measure);
	return `Moved most: ${most.row.label}, ${measure.text(most.from)} to ${measure.text(most.to)}${points}${worth}`;
}

/**
 * What a dumbbell shows: of what, now read against then, how many rows it was given and drew, what
 * moved most, how many rows have no value at all, and how many lack one end.
 */
export function describeDumbbell(
	rows: readonly DumbbellRow[],
	at: Wording & { shown: number },
): string {
	const missing = missingEnds(rows);
	return summary(
		[
			`Dumbbell chart of ${at.measure.label}`,
			`${at.toLabel} against ${at.fromLabel}`,
			shownOf(rows.length, at.shown, "row"),
		],
		[
			movedMostText(rows, at),
			noValue(missing.both, "row"),
			noValue(missing.one, "row with an end missing", "rows with an end missing"),
		],
	);
}
