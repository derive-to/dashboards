import type { Env } from "../data/types";
import { X_ROOM } from "../marks/axes";
import { widestReach } from "../marks/dot";
import { type Legend, legend, underHeader } from "../marks/legend";
import { type Place, placeOn, ticksAcross, type ValueAxis, valueAxis } from "../scale/value";
import type { Box } from "../scene/types";
import { MUTED } from "../theme";
import type { DumbbellOptions } from "./dumbbell";
import { anyValue, type DumbbellRow, nowText, type Says } from "./dumbbell-data";
import { hasRoom, type Reach, type RowFrame, reachOf, rowFrame, rowPlot } from "./row-chart";

// Where a dumbbell's rows go: the shared row frame, with room for the key of the two dots above
// the rows and for the axis under them. The key is given up before the rows are: a chart whose
// key leaves no row drawn draws its rows without it. The numbers beside the dots take what room
// `reachOf` gives each side. When that is too little for them, the numbers then are left out
// first, then the numbers now, before the plot is squeezed: a dot's place says more than its
// number. Where zero stands is worked out here too, for the numbers kept off it.

/** Which numbers the rows write beside their dots: both, the value now only, or none. */
export type NumbersWritten = "both" | "to" | "none";

export type DumbbellLayout = {
	frame: RowFrame;
	reach: Reach;
	written: NumbersWritten;
	axis: ValueAxis;
	/** A value's place along a row. */
	x: Place;
	plot: Box;
	/** The legend over the rows (a key to the two dots), when it leaves room for them. */
	legend: Legend | undefined;
	/** The rows drawn: the first that fit. */
	kept: DumbbellRow[];
	/** Whether any row has a value to draw. */
	drawn: boolean;
	/** Where the zero line stands, when the axis holds zero; nothing when it does not. */
	zero: number | undefined;
	/** The height of the middle of the line under the axis that counts the rows left out. */
	moreY: number;
};

/**
 * A row's dot: its radius, and the room from its middle to the outer edge of its stroke, the
 * wider of the dot now's ring and the dot then's hollow stroke.
 */
export const DOT = 5;
export const DOT_REACH = widestReach(DOT);

/** The numbers a choice writes: each value now with its arrow, and each value then. */
function textsOf(rows: readonly DumbbellRow[], written: NumbersWritten, says: Says): string[] {
	const now = rows.flatMap((r) => (r.to === null ? [] : [nowText(r, r.to, says)]));
	const then = rows.flatMap((r) => (r.from === null ? [] : [says.measure.text(r.from)]));
	return { both: [...now, ...then], to: now, none: [] }[written];
}

/**
 * Where the dots may go, and which numbers are written: both when they have the room they ask
 * for each side of the plot, else the value now alone when it has, else none. `reachOf` keeps
 * the plot its least width whatever the numbers ask, and gives back the room of numbers that
 * do not fit, so the reach of numbers now with no room is the reach of none.
 */
function reachFor(rows: readonly DumbbellRow[], frame: RowFrame, at: { says: Says; env: Env }) {
	const { env } = at;
	const reachWith = (written: NumbersWritten) =>
		reachOf(frame, textsOf(rows, written, at.says), { env, bothSides: true });
	const both = reachWith("both");
	if (both.fits) return { written: "both" as const, reach: both };
	const now = reachWith("to");
	return { written: now.fits ? ("to" as const) : ("none" as const), reach: now };
}

/**
 * The key over the rows: a ring for then and a dot for now. It is grey on purpose: it explains
 * the two shapes, not a colour, since the rows are coloured by their change. Do not colour it.
 */
export function keyOver(options: DumbbellOptions, env: Env): Legend {
	const items = [
		{ key: "from", label: options.fromLabel, color: MUTED, shape: "ring" as const },
		{ key: "to", label: options.toLabel, color: MUTED, shape: "dot" as const },
	];
	return legend(items, { ...underHeader(options, env), measure: env.measure });
}

/** A dumbbell's rows: under its key when it has one, over the axis that gives the scale. */
export const rowRule = (options: DumbbellOptions, key?: Legend) => ({
	header: options,
	above: key?.height ?? 0,
	below: X_ROOM,
});

/** Where the rows go under a key of this height, and where a value sits along a row. */
function arranged(
	rows: readonly DumbbellRow[],
	options: DumbbellOptions,
	at: { env: Env; legend?: Legend },
) {
	const { env } = at;
	const labels = rows.map((r) => r.label);
	const frame = rowFrame(labels, rowRule(options, at.legend), env);
	const { written, reach } = reachFor(rows, frame, { says: options, env });
	const values = rows.flatMap((r) => [r.from, r.to].filter((v): v is number => v !== null));
	// The dots at the axis's ends are drawn whole, inside the plot; ticks are counted over what the
	// dots get.
	const from = reach.from + DOT_REACH;
	const to = reach.to - DOT_REACH;
	const axis = valueAxis(values, {
		zero: "near",
		count: ticksAcross(to - from),
		reads: options.measure,
	});
	const x = placeOn(axis, from, to);
	const plot = rowPlot(frame, reach, frame.shown);
	const moreY = plot.y + plot.height + X_ROOM + frame.rowHeight / 2;
	const kept = rows.slice(0, frame.shown);
	const zero = axis.min <= 0 && axis.max >= 0 ? x(0) : undefined;
	const drawn = anyValue(rows);
	return { frame, reach, written, axis, x, plot, legend: at.legend, kept, drawn, zero, moreY };
}

/** Where the rows go, with the key over them when it leaves room for a row, else without it. */
export function layoutOf(
	rows: readonly DumbbellRow[],
	options: DumbbellOptions,
	env: Env,
): DumbbellLayout {
	const keyed = arranged(rows, options, { env, legend: keyOver(options, env) });
	if (hasRoom(keyed.frame, keyed.reach, true)) return keyed;
	const unkeyed = arranged(rows, options, { env });
	// What it asks for is the same either way: room for its key too, drawn where it has it.
	return { ...unkeyed, frame: { ...unkeyed.frame, natural: keyed.frame.natural } };
}
