import type { Env } from "../data/types";
import { lengthsOn, type Place } from "../scale/value";
import type { Box } from "../scene/types";
import {
	keptRows,
	type Reach,
	type RowFrame,
	reachOf,
	rowFrame,
	rowPlot,
	type Slotted,
	slotsOf,
	slotted,
} from "./row-chart";
import type { WaterfallOptions } from "./waterfall";
import { labelOf, type WaterfallRow } from "./waterfall-data";

// Where a waterfall's rows go: the rows' frame, where the bars run between (on both sides of
// zero when a running total goes below it), a value's place along a row, and which rows are
// drawn. When the rows do not all fit, the changes just before a closing total are left out and
// the closing total is kept under the line that counts them.

export type WaterfallLayout = {
	frame: RowFrame;
	reach: Reach;
	x: Place;
	/** The rows drawn, each in its slot. */
	kept: Slotted<WaterfallRow>[];
	/** The slot of the line that counts the rows left out. */
	moreSlot: number;
	/** Whether any row has a value to draw. */
	drawn: boolean;
	/** Whether the rows' numbers are written: all of them, or none when the widest has no room. */
	numbers: boolean;
	/** The box the rows drawn take, down to the last of them. */
	plot: Box;
};

/**
 * The rows drawn and the slot of the line that counts the rest: every row when all fit, else
 * the first that fit less one, and a closing total kept under the line in place of a change.
 */
const keptOf = (rows: readonly WaterfallRow[], shown: number) =>
	slotted(
		rows,
		keptRows(rows, shown, (row) => row === rows.at(-1) && row.leg.total),
	);

/** Where the rows go and which of them are drawn. */
export function layoutOf(
	rows: readonly WaterfallRow[],
	options: WaterfallOptions,
	env: Env,
): WaterfallLayout {
	// The names' column is as wide as the rows drawn need, the closing total kept among them.
	const labelsOf = (shown: number) => keptOf(rows, shown).kept.map(({ row }) => row.label);
	const frame = rowFrame(
		rows.map((row) => row.label),
		{ header: options, labelsOf },
		env,
	);
	const ends = rows.flatMap(({ leg }) => (leg.known ? [leg.from, leg.to] : []));
	const wording = { measure: options.measure, points: options.points };
	const texts = rows.map((row) => labelOf(row.leg, wording));
	const reach = reachOf(frame, texts, { env, bothSides: ends.some((v) => v < 0) });
	const slots = keptOf(rows, frame.shown);
	return {
		frame,
		reach,
		x: lengthsOn(ends, reach.from, reach.to),
		...slots,
		drawn: ends.length > 0,
		numbers: reach.fits,
		// The rows are in slot order: the last drawn ends the plot.
		plot: rowPlot(frame, reach, slotsOf(slots.kept)),
	};
}
