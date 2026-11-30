import { keyOf } from "../data/rows";
import type { Env } from "../data/types";
import type { AllWords } from "../data/words";
import { X_ROOM, zeroLine } from "../marks/axes";
import { dot } from "../marks/dot";
import { marked, NOTE_LINE, uprightNotes } from "../marks/notes";
import { xGrid } from "../marks/x-axis";
import type { Paint, SceneNode } from "../scene/types";
import { MARK, MUTED, signPaint, TEXT } from "../theme";
import { type IntervalRow, numbersOf, type Says, sideOf, wholeOf } from "./interval-data";
import { DOT, type IntervalLayout } from "./interval-layout";
import { type RowFrame, rowName } from "./row-chart";

// One row of an interval chart: a thin pale band from the interval's low to its high, the
// estimate a dot on it, and after the marks its numbers, the estimate and then the interval in
// grey. With a line to judge by, a row is coloured only when its whole interval is clear of the
// line: good or bad by the side the measure says is better, where the axis says worse and better
// in words, else the chart's own colour. A row that crosses the line is grey, as strong as any
// other: wide and not settled is not small. Then the axis under the rows, the line and its name.

/** What a row is drawn with: where values sit, which numbers are written, and what says its colour. */
export type IntervalAt = Says & {
	frame: RowFrame;
	x: IntervalLayout["x"];
	written: IntervalLayout["written"];
	column: IntervalLayout["column"];
	/** Whether worse and better are written at the axis's ends: only then is a row good or bad. */
	sided: boolean;
	/** The chart's own colour: every row's with no line, and a clear row's when no side is better. */
	own: Paint;
	words: AllWords;
	env: Env;
};

/**
 * How thick the band is: twice the house corner, so its ends are round, and thinner than the
 * dot, so the estimate reads over it.
 */
const BAND = 2 * MARK.round;

/**
 * A row's colour. With no line, the chart's own. With one, a row is coloured only when its
 * whole interval is clear of it: good or bad where the picture says which side is which, else
 * the chart's own. A row that crosses the line, and one with no interval to judge, is grey.
 */
export function colorOf(
	row: IntervalRow,
	at: Pick<IntervalAt, "measure" | "reference" | "sided" | "own">,
): Paint {
	if (at.reference === undefined) return at.own;
	const side = sideOf(row, at);
	if (side === undefined || side === 0) return MUTED;
	return at.sided ? signPaint(side, at.measure, at.own) : at.own;
}

/** The band from a row's low to its high, when it has both and its estimate. */
function band(row: IntervalRow, at: { y: number; paint: Paint; x: IntervalAt["x"] }): SceneNode[] {
	const whole = wholeOf(row);
	if (whole === undefined) return [];
	const from = at.x(whole.low);
	// Ends a float's rounding the wrong way round are one place.
	const width = Math.max(0, at.x(whole.high) - from);
	return [
		{
			kind: "rect",
			part: "band",
			key: keyOf(row),
			x: from,
			y: at.y - BAND / 2,
			width,
			height: BAND,
			radius: BAND / 2,
			fill: at.paint,
			opacity: MARK.areaFill,
		},
	];
}

/**
 * A row's numbers, in one column past the marks: the estimate, then its interval in the small
 * grey words' colour and weight. One text, so the two are read and measured as one.
 */
function numbers(row: IntervalRow, y: number, at: IntervalAt): SceneNode[] {
	const { written, measure, words } = at;
	const said = numbersOf(row, { written, text: measure.text, range: words.histogram.range });
	if (said === undefined) return [];
	const span = { text: said.span, fill: TEXT.tick.fill, weight: TEXT.tick.weight };
	return [
		{
			kind: "text",
			part: "value",
			key: keyOf(row),
			x: at.column,
			y,
			text: `${said.value}${said.span}`,
			...(said.span === "" ? {} : { runs: [{ text: said.value }, span] }),
			...TEXT.value,
			baseline: "middle",
		},
	];
}

/** A row: its name, its band, its dot on the band, and its numbers after them. */
export function rowNodes(row: IntervalRow, slot: number, at: IntervalAt): SceneNode[] {
	const y = at.frame.middle(slot);
	const key = keyOf(row);
	const paint = colorOf(row, at);
	const estimate =
		row.value === null
			? []
			: [dot({ x: at.x(row.value), y, r: DOT, color: paint, part: "dot", key })];
	return [
		rowName(row.label, { frame: at.frame, slot, env: at.env, key }),
		...band(row, { y, paint, x: at.x }),
		...estimate,
		...numbers(row, y, at),
	];
}

/** The two words at the axis's ends, under its numbers: which side of the line is worse, which better. */
function sideWords(layout: IntervalLayout, at: Pick<IntervalAt, "measure" | "words">): SceneNode[] {
	if (!layout.sided) return [];
	const { plot } = layout;
	const { worse, better } = at.words.interval;
	const up = at.measure.better === "up";
	const word = (text: string, x: number, anchor: "start" | "end"): SceneNode => ({
		kind: "text",
		part: "axis-name",
		x,
		y: plot.y + plot.height + X_ROOM,
		text,
		...TEXT.tick,
		anchor,
		baseline: "hanging",
	});
	return [
		word(up ? worse : better, plot.x, "start"),
		word(up ? better : worse, plot.x + plot.width, "end"),
	];
}

/**
 * The axis under the rows: an upright hairline at each tick and the numbers that fit under
 * them, the zero line when the axis holds zero, and the two words at its ends. Zero is left to
 * the line the rows are judged by when that stands on it: one line there, the named one.
 */
export function axisNodes(
	layout: IntervalLayout,
	at: Pick<IntervalAt, "measure" | "reference" | "words" | "env">,
): SceneNode[] {
	const { plot, x, axis, frame } = layout;
	const { reference, env } = at;
	const onZero = reference !== undefined && Math.abs(x(reference.value) - x(0)) < MARK.hair;
	return [
		...xGrid(axis, {
			plot,
			place: x,
			reads: at.measure,
			measure: env.measure,
			min: frame.left,
			max: env.width,
		}),
		...(onZero ? [] : zeroLine(axis, { plot, place: x, upright: true })),
		...sideWords(layout, at),
	];
}

/**
 * The line the rows are judged by: upright and dashed, down the rows, named with its value in
 * the lane over them. The name stays in its lane: with no room there it is left out, never set
 * over a row.
 */
export function lineNodes(
	layout: IntervalLayout,
	at: Pick<IntervalAt, "measure" | "reference" | "env">,
): { line: SceneNode[]; name: SceneNode[] } {
	const { reference, env } = at;
	if (reference === undefined) return { line: [], name: [] };
	const { plot } = layout;
	const room = {
		plot,
		measure: env.measure,
		lane: NOTE_LINE,
		sides: { min: 0, max: env.width },
	};
	const notes = uprightNotes([reference], { place: layout.x, text: at.measure.text }, room);
	// Only the places in the lane are tried: a name is offered lines further down, among the rows.
	const laned = notes.map((note) => ({
		...note,
		spots: note.spots.filter((spot) => spot.box.y < plot.y),
	}));
	const { lines, names } = marked(laned, room);
	return { line: lines, name: names };
}
