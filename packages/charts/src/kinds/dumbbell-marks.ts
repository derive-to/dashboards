import { keyOf } from "../data/rows";
import type { Env, Measure } from "../data/types";
import { zeroLine } from "../marks/axes";
import { dot } from "../marks/dot";
import { xGrid } from "../marks/x-axis";
import type { Paint, SceneNode } from "../scene/types";
import { MARK, signPaint, TEXT } from "../theme";
import { changeAsWritten, type DumbbellRow, nowText, type Says } from "./dumbbell-data";
import { DOT, DOT_REACH, type DumbbellLayout, type NumbersWritten } from "./dumbbell-layout";
import { type RowFrame, rowName, rowValue } from "./row-chart";

// One row of a dumbbell: where a thing was (a hollow dot) and where it is now (a filled dot),
// joined by a faint link. The row is the good colour when the change went the way the measure
// wants and the bad one when it did not, and the arrow beside the value now says which way it
// went. A row with no arrow (its value now has no room, its change reads as none, or it has no
// value then) is coloured as no change: grey among good and bad, so the colour is never the only
// sign. A measure with no better way colours every row the chart's own colour. Then the
// hairlines and numbers of the axis under the rows, and its zero line, the shared `zeroLine`,
// drawn under the rows; no number is written across it.

/**
 * What a row is drawn with: where values sit and where zero is, how a change is read, which
 * numbers are written, and the chart's colour.
 */
export type DumbbellAt = Says & {
	frame: RowFrame;
	x: DumbbellLayout["x"];
	/** Where the zero line stands, when the axis holds zero; nothing when it does not. */
	zero: number | undefined;
	written: NumbersWritten;
	/** The chart's own colour: every row's when the measure has no better way. */
	own: Paint;
	env: Env;
};

/**
 * How thick the link between two dots is: the change itself, so heavier than a line, and still
 * thinner than the dots so both ends read.
 */
const LINK = 4;

/** Which way a row's value now is written from its dot: away from where it was. */
const rises = (row: DumbbellRow) => row.from === null || row.to === null || row.to >= row.from;

/** Where a number beside a dot at `x` may go: past the dot's ring, and never across zero. */
const besideDot = (x: number, y: number, at: DumbbellAt) => ({
	left: x - DOT_REACH,
	right: x + DOT_REACH,
	y,
	frame: at.frame,
	env: at.env,
	...(at.zero === undefined ? {} : { zero: at.zero }),
});

/** The value now with its arrow, past its dot on the side away from where it was. */
function nowNumber(row: DumbbellRow, y: number, at: DumbbellAt): SceneNode[] {
	if (row.to === null || at.written === "none") return [];
	return rowValue(nowText(row, row.to, at), {
		...besideDot(at.x(row.to), y, at),
		toRight: rises(row),
	});
}

/** The value then, quieter, past its dot on its own far side. */
function thenNumber(row: DumbbellRow, y: number, at: DumbbellAt): SceneNode[] {
	if (row.from === null || at.written !== "both") return [];
	return rowValue(at.measure.text(row.from), {
		...besideDot(at.x(row.from), y, at),
		toRight: !rises(row) || row.to === null,
		text: TEXT.tick,
	});
}

/**
 * A row's colour: its change where the arrow beside the value now says it too, else no change,
 * so not where that number has no room or no arrow. Whether the number has room does not hang
 * on its row's height, so it is asked at any.
 */
export function colorOf(row: DumbbellRow, at: DumbbellAt): Paint {
	const arrowed = nowNumber(row, 0, at).length > 0;
	return signPaint(arrowed ? changeAsWritten(row, at).sign : 0, at.measure, at.own);
}

/** The link between the two dots, when the row has both. */
function link(row: DumbbellRow, at: { y: number; paint: Paint; x: DumbbellAt["x"] }): SceneNode[] {
	if (row.from === null || row.to === null) return [];
	return [
		{
			kind: "line",
			part: "link",
			key: keyOf(row),
			x1: at.x(row.from),
			x2: at.x(row.to),
			y1: at.y,
			y2: at.y,
			stroke: at.paint,
			strokeWidth: LINK,
			opacity: MARK.faint,
		},
	];
}

/** A row: its name, the link, both dots and their numbers on their outer sides. */
export function rowNodes(row: DumbbellRow, slot: number, at: DumbbellAt): SceneNode[] {
	const y = at.frame.middle(slot);
	const key = keyOf(row);
	const paint = colorOf(row, at);
	const end = (value: number | null, hollow: boolean): SceneNode[] =>
		value === null
			? []
			: [
					dot({
						x: at.x(value),
						y,
						r: DOT,
						color: paint,
						hollow,
						part: hollow ? "from" : "to",
						key,
					}),
				];
	return [
		rowName(row.label, { frame: at.frame, slot, env: at.env, key }),
		...link(row, { y, paint, x: at.x }),
		...end(row.from, true),
		...end(row.to, false),
		...nowNumber(row, y, at),
		...thenNumber(row, y, at),
	];
}

/**
 * The axis under the rows: an upright hairline at each tick, the numbers that fit under them, and
 * the zero line when the axis holds zero.
 */
export function axisNodes(layout: DumbbellLayout, at: { measure: Measure; env: Env }): SceneNode[] {
	const { plot, x, axis, frame } = layout;
	return [
		...xGrid(axis, {
			plot,
			place: x,
			reads: at.measure,
			measure: at.env.measure,
			min: frame.left,
			max: at.env.width,
		}),
		...zeroLine(axis, { plot, place: x, upright: true }),
	];
}
