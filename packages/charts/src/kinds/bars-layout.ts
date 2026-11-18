import type { Env } from "../data/types";
import { lengthsOn, type Place } from "../scale/value";
import type { Box } from "../scene/types";
import type { BarOptions } from "./bars";
import { type BarRow, inFocus, textOf } from "./bars-data";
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

// Where ranked bars go: the rows' frame, where the bars run between, a value's place along a
// row, and which rows are drawn when not all fit. A row in focus kept from past the cut is
// drawn under the line that counts the rows left out.

export type BarLayout = {
	frame: RowFrame;
	reach: Reach;
	x: Place;
	/** The rows drawn, each in its slot: the first that fit, a row in focus never the one left out. */
	kept: Slotted<BarRow>[];
	/** The slot of the line that counts the rows left out. */
	moreSlot: number;
	/** Whether any row has a value to draw. */
	drawn: boolean;
	/** Whether the rows' numbers are written: all of them, or none when the widest has no room. */
	numbers: boolean;
	/** The box the rows drawn take, down to the last of them. */
	plot: Box;
};

/** Where the rows go and which of them are drawn. */
export function layoutOf(rows: readonly BarRow[], options: BarOptions, env: Env): BarLayout {
	const { measure, focus } = options;
	const matters = (row: BarRow) => focus !== undefined && inFocus(row, focus);
	const frame = rowFrame(
		rows.map((row) => row.label),
		{
			header: options,
			labelsOf: (shown) => keptRows(rows, shown, matters).map((row) => row.label),
		},
		env,
	);
	const lengths = rows.flatMap((row) => [row.value ?? 0, row.against ?? 0]);
	const texts = rows.flatMap((row) =>
		row.value === null ? [] : [textOf(row, row.value, measure)],
	);
	const reach = reachOf(frame, texts, { env, bothSides: lengths.some((v) => v < 0) });
	const slots = slotted(rows, keptRows(rows, frame.shown, matters));
	return {
		frame,
		reach,
		x: lengthsOn(lengths, reach.from, reach.to),
		...slots,
		drawn: rows.some((row) => row.value !== null),
		numbers: reach.fits,
		plot: rowPlot(frame, reach, slotsOf(slots.kept)),
	};
}
