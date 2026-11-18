import type { Points } from "../data/format";
import { keyOf } from "../data/rows";
import type { Env, Measure } from "../data/types";
import type { Place } from "../scale/value";
import type { Paint, SceneNode } from "../scene/types";
import { MUTED, signPaint } from "../theme";
import { barThick, type RowFrame, rowBar, rowName, rowValue, type Slotted } from "./row-chart";
import { labelOf, signedOrEnds, type WaterfallRow } from "./waterfall-data";

// One waterfall row's marks: its name, its bar and its value, and the hairline that carries the
// running total from one bar to the next. A row with no value is its name alone, and no hairline
// runs into it or out of it: the running total is not known to pass there unchanged. A bar's
// colour and the side its number sits on follow the step's own sign, not the running total's,
// so a change too small to move a large total still reads as the change it is.

/** What every row of a waterfall is drawn with. */
export type WaterfallAt = {
	frame: RowFrame;
	x: Place;
	measure: Measure;
	/** How the host writes a change in a share, in points. */
	points: Points | undefined;
	/** The chart's own colour: a change's when the measure says no way is better. */
	own: Paint;
	/** Whether the bars' numbers are written: all of them, or none when the widest has no room. */
	numbers: boolean;
	env: Env;
};

/**
 * A bar's colour: a total is neutral data, grey. A change is good, bad or grey for none by the
 * measure, read off the way it went as written; the chart's own colour when the measure says no
 * way is better. With no numbers written nothing on the page says good or bad, so a change is
 * drawn neutral: grey when the measure has a better way, the chart's own colour when it has none.
 */
export function colorOf(
	row: WaterfallRow,
	at: Pick<WaterfallAt, "measure" | "points" | "own" | "numbers">,
): Paint {
	if (row.leg.total) return MUTED;
	const sign = at.numbers ? signedOrEnds(row.leg, at).sign : 0;
	return signPaint(sign, at.measure, at.own);
}

/** One row: its name, and its bar and value when it has one. */
export function rowNodes(row: WaterfallRow, slot: number, at: WaterfallAt): SceneNode[] {
	const { frame, x } = at;
	const { leg } = row;
	const name = rowName(row.label, { frame, slot, env: at.env, key: keyOf(row) });
	if (!leg.known) return [name];
	const mid = frame.middle(slot);
	const from = x(leg.from);
	const to = x(leg.to);
	const toRight = leg.total ? leg.to >= 0 : leg.change >= 0;
	// A change floats off zero, so its number may go past its other end; a total stands on zero.
	const value = {
		left: Math.min(from, to),
		right: Math.max(from, to),
		toRight,
		y: mid,
		frame,
		env: at.env,
		floats: !leg.total,
		// The zero line may stand mid-plot, among the changes: no number is written across it.
		zero: x(0),
	};
	const thick = barThick(frame.rowHeight);
	return [
		name,
		rowBar({ from, to, mid, thick, fill: colorOf(row, at), key: keyOf(row) }),
		...(at.numbers ? rowValue(labelOf(leg, at), value) : []),
	];
}

/**
 * The hairline from a bar's end down to the next row, at the running total between them: only
 * between two rows drawn next to each other that both have a value, so none crosses the line
 * that counts the rows left out, and none passes a step whose change is not known.
 */
export function joinNodes(
	kept: readonly Slotted<WaterfallRow>[],
	at: Pick<WaterfallAt, "frame" | "x">,
): SceneNode[] {
	const { frame } = at;
	const thick = barThick(frame.rowHeight);
	return kept.flatMap(({ row, slot }, i): SceneNode[] => {
		const next = kept[i + 1];
		if (next?.slot !== slot + 1 || !row.leg.known || !next.row.leg.known) return [];
		const x = at.x(row.leg.to);
		const mid = frame.middle(slot);
		const y1 = mid + thick / 2;
		const y2 = mid + frame.rowHeight - thick / 2;
		return [{ kind: "line", part: "join", x1: x, x2: x, y1, y2, stroke: MUTED }];
	});
}
