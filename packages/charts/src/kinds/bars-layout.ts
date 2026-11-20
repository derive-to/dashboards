import type { Env, Measure } from "../data/types";
import { lengthsOn, type Place } from "../scale/value";
import type { Box } from "../scene/types";
import type { BarOptions } from "./bars";
import { type BarRow, inFocus, textOf } from "./bars-data";
import {
	keptRows,
	LEAST_BARE_MARKS,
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
// drawn under the line that counts the rows left out. Every bar carries its number: in full
// where the room allows, else short (the measure's tick, "$1.5M", "-$205"), and a chart with
// room for neither draws no bar, so a bar below zero never reads as one above it.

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
	/** How the rows' numbers are written: in full, or short; none when even short ones have no room. */
	write: Write | undefined;
	/** The box the rows drawn take, down to the last of them. */
	plot: Box;
};

/** How a row's number is written. */
export type Write = (row: BarRow, value: number) => string;

/**
 * How the rows' numbers are written, the frame they are written in, and where the bars run
 * between them: in full when the widest has room; else short; else short with the names left
 * to the tooltip and the table, their column given to the numbers; else not at all.
 */
function writing(rows: readonly BarRow[], frame: RowFrame, at: { measure: Measure; env: Env }) {
	const bothSides = rows.some((row) => (row.value ?? 0) < 0 || (row.against ?? 0) < 0);
	const full: Write = (row, v) => textOf(row, v, at.measure);
	const short: Write = (_row, v) => at.measure.tick(v);
	const unnamed = { ...frame, names: 0, left: 0 };
	const tries = [
		{ write: full, frame, least: undefined },
		{ write: short, frame, least: undefined },
		{ write: short, frame: unnamed, least: LEAST_BARE_MARKS },
	].map(({ least, ...one }) => {
		const texts = rows.flatMap((row) => (row.value === null ? [] : [one.write(row, row.value)]));
		const room = { env: at.env, bothSides, ...(least === undefined ? {} : { least }) };
		return { ...one, reach: reachOf(one.frame, texts, room) };
	});
	const fits = tries.find(({ reach }) => reach.fits);
	if (fits !== undefined) return fits;
	return { write: undefined, frame, reach: reachOf(frame, [], { env: at.env, bothSides }) };
}

/** Where the rows go and which of them are drawn. */
export function layoutOf(rows: readonly BarRow[], options: BarOptions, env: Env): BarLayout {
	const { measure, focus } = options;
	const matters = (row: BarRow) => focus !== undefined && inFocus(row, focus);
	const named = rowFrame(
		rows.map((row) => row.label),
		{
			header: options,
			labelsOf: (shown) => keptRows(rows, shown, matters).map((row) => row.label),
		},
		env,
	);
	const lengths = rows.flatMap((row) => [row.value ?? 0, row.against ?? 0]);
	const { write, reach, frame } = writing(rows, named, { measure, env });
	const slots = slotted(rows, keptRows(rows, frame.shown, matters));
	return {
		frame,
		reach,
		x: lengthsOn(lengths, reach.from, reach.to),
		...slots,
		drawn: rows.some((row) => row.value !== null),
		write,
		plot: rowPlot(frame, reach, slotsOf(slots.kept)),
	};
}
