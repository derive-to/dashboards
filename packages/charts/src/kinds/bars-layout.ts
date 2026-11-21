import type { Env, Measure } from "../data/types";
import { lengthsOn, type Place } from "../scale/value";
import type { Box } from "../scene/types";
import { TEXT } from "../theme";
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

/** The least width a cut name is given: a letter or two and its ellipsis. Narrower, it is left out. */
const LEAST_NAME = 2 * TEXT.name.size;

/**
 * How the rows' numbers are written, the frame they are written in, and where the bars run
 * between them: in full when the widest has room; else short; else short beside shorter bars;
 * else short beside the names cut to the room the numbers and the shortest bars leave them;
 * else, when that is too little for a cut name, short with the names left to the tooltip and
 * the table; else not at all.
 */
function writing(rows: readonly BarRow[], frame: RowFrame, at: { measure: Measure; env: Env }) {
	const bothSides = rows.some((row) => (row.value ?? 0) < 0 || (row.against ?? 0) < 0);
	const full: Write = (row, v) => textOf(row, v, at.measure);
	const short: Write = (_row, v) => at.measure.tick(v);
	const tried = (write: Write, framed: RowFrame, least?: number) => {
		const texts = rows.flatMap((row) => (row.value === null ? [] : [write(row, row.value)]));
		const room = { env: at.env, bothSides, ...(least === undefined ? {} : { least }) };
		return { write, frame: framed, reach: reachOf(framed, texts, room) };
	};
	const tries = [tried(full, frame), tried(short, frame), tried(short, frame, LEAST_BARE_MARKS)];
	const fits = tries.find(({ reach }) => reach.fits);
	if (fits !== undefined) return fits;
	const bare = tried(short, { ...frame, names: 0, left: 0 }, LEAST_BARE_MARKS);
	if (!bare.reach.fits)
		return { write: undefined, frame, reach: reachOf(frame, [], { env: at.env, bothSides }) };
	// The names take what the numbers and the shortest bars leave, cut to it.
	const gap = frame.left - frame.names;
	const names = Math.min(
		frame.names,
		Math.floor(bare.reach.to - bare.reach.from - LEAST_BARE_MARKS - gap),
	);
	if (names < LEAST_NAME) return bare;
	return tried(short, { ...frame, names, left: names + gap }, LEAST_BARE_MARKS);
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
