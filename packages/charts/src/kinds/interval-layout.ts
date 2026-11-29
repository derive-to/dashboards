import type { Env, Header } from "../data/types";
import type { AllWords } from "../data/words";
import { X_ROOM } from "../marks/axes";
import { dotReach } from "../marks/dot";
import { NOTE_LINE } from "../marks/notes";
import { type Place, placeOn, spanAxis, ticksAcross, type ValueAxis } from "../scale/value";
import type { Box } from "../scene/types";
import { LINE, SPACE, TEXT } from "../theme";
import {
	anyValue,
	type IntervalRow,
	numbersOf,
	type Says,
	scaled,
	type Writes,
	type Written,
} from "./interval-data";
import { type Reach, type RowFrame, type RowRule, reachOf, rowFrame, rowPlot } from "./row-chart";

// Where an interval chart's rows go: the frame every chart of rows uses, with a lane over the
// rows for the name of the line they are judged by, the axis under them, and under that a line
// for the two words that say which side is better. The numbers stand in one column past the
// marks, so none is written across the line; when they would squeeze the marks, the intervals
// give way first, then the estimates, for every row at once: a row's place against the line is
// the picture, and its numbers are a pointer away.

export type IntervalLayout = {
	frame: RowFrame;
	reach: Reach;
	written: Written;
	/** Where the column of numbers past the marks starts. */
	column: number;
	axis: ValueAxis;
	/** A value's place along a row. */
	x: Place;
	plot: Box;
	/** The rows drawn: the first that fit. */
	kept: IntervalRow[];
	/** Whether any row has an estimate to draw. */
	drawn: boolean;
	/** Whether the two words at the axis's ends, worse and better, are owed and have room there. */
	sided: boolean;
	/** The height of the middle of the line under the axis that counts the rows left out. */
	moreY: number;
};

/**
 * A row's dot: its radius, a dumbbell's own (typed here too, so neither kind brings the other
 * into a bundle), and the room from its middle to the outer edge of its ring.
 */
export const DOT = 5;
const DOT_REACH = dotReach(DOT);

/**
 * The least the marks keep across before a row's numbers are written: three times a row chart's
 * usual least, since here the marks' widths are the picture, and in less an interval hides
 * behind its own dot. Numbers that would leave less are left out, the intervals first.
 */
const LEAST_MARKS = 120;

/** Whether the chart says which side of its line is better: it has a line, and its measure says which way is. */
const takesSides = (says: Says) =>
	says.reference !== undefined && says.measure.better !== undefined;

/**
 * An interval chart's rows: under the lane that names its line, when it has one, and over its
 * axis and the line of worse and better. It turns on what the chart is given, never on its room,
 * so the height it asks for is one.
 */
export const rowRule = (rule: Header & Says): RowRule => ({
	header: rule,
	above: rule.reference === undefined ? 0 : NOTE_LINE,
	below: X_ROOM + (takesSides(rule) ? LINE.tick : 0),
});

/**
 * Where the marks may go, and which numbers are written: the estimate and its interval when
 * they leave the marks their least, else the estimate alone when it does, else none. `reachOf`
 * gives back the room of numbers that do not fit, so the reach of estimates with no room is the
 * reach of none.
 */
function reachFor(
	rows: readonly IntervalRow[],
	frame: RowFrame,
	at: { writes: Omit<Writes, "written">; env: Env },
) {
	const reachWith = (written: Written) => {
		const texts = rows.flatMap((row) => {
			const numbers = numbersOf(row, { ...at.writes, written });
			return numbers === undefined ? [] : [`${numbers.value}${numbers.span}`];
		});
		return reachOf(frame, texts, { env: at.env, least: LEAST_MARKS });
	};
	const both = reachWith("both");
	if (both.fits) return { written: "both" as const, reach: both };
	const value = reachWith("value");
	return { written: value.fits ? ("value" as const) : ("none" as const), reach: value };
}

/** Whether the two words at the axis's ends fit under the plot, clear of each other. */
function sidesFit(plot: Box, at: { words: AllWords; env: Env }): boolean {
	const { worse, better } = at.words.interval;
	const wide = at.env.measure(worse, TEXT.tick) + at.env.measure(better, TEXT.tick);
	return wide + SPACE.ticks <= plot.width;
}

/** Where the rows go, where a value sits along a row, and which numbers and words have room. */
export function layoutOf(
	rows: readonly IntervalRow[],
	rule: Header & Says,
	at: { words: AllWords; env: Env },
): IntervalLayout {
	const { env, words } = at;
	const under = rowRule(rule);
	const frame = rowFrame(
		rows.map((row) => row.label),
		under,
		env,
	);
	const writes = { text: rule.measure.text, range: words.histogram.range };
	const { written, reach } = reachFor(rows, frame, { writes, env });
	// The dots at the axis's ends are drawn whole, inside the plot; ticks are counted over what the
	// dots get.
	const from = reach.from + DOT_REACH;
	const to = reach.to - DOT_REACH;
	// The axis runs from the lowest value to the highest and no further, as a swarm's does: an
	// interval's width is what is read, and round ends past the data would spend the plot on none.
	const axis = spanAxis(scaled(rows, rule), {
		zero: "near",
		count: ticksAcross(to - from),
		reads: rule.measure,
	});
	const plot = rowPlot(frame, reach, frame.shown);
	return {
		frame,
		reach,
		written,
		column: reach.to + SPACE.value,
		axis,
		x: placeOn(axis, from, to),
		plot,
		kept: rows.slice(0, frame.shown),
		drawn: anyValue(rows),
		sided: takesSides(rule) && sidesFit(plot, at),
		moreY: plot.y + plot.height + (under.below ?? 0) + frame.rowHeight / 2,
	};
}
