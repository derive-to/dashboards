import { least, most } from "../data/range";
import type { Env, Measure } from "../data/types";
import { X_ROOM } from "../marks/axes";
import { NOTE_LINE } from "../marks/notes";
import {
	lengthsOn,
	type Place,
	placeable,
	placeOn,
	spanAxis,
	ticksAcross,
	type ValueAxis,
} from "../scale/value";
import type { Box } from "../scene/types";
import { TEXT } from "../theme";
import type { BarOptions } from "./bars";
import { type BarRow, inFocus, textOf } from "./bars-data";
import {
	type Against,
	anyBelow,
	differenceOf,
	gapAfter,
	namesInside,
	type Says,
	signedOf,
	withGap,
} from "./bars-read";
import {
	keptRows,
	LEAST_BARE_MARKS,
	type Reach,
	ROW,
	type RowFrame,
	type RowRule,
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
// room for neither draws no bar, so a bar below zero never reads as one above it. With a goal
// for each row the gap from it follows the number, for every row or for none. With the names
// inside the bars there is no column of names, and the rows are as low as a row may be. Around
// a level the bars start at the level, on an axis that counts from it.

export type BarLayout = {
	frame: RowFrame;
	reach: Reach;
	/** A value's place along a row. */
	x: Place;
	/** Where every bar starts: zero's place, or the level's when the bars are read around one. */
	base: number;
	/** The rows drawn, each in its slot: the first that fit, a row in focus never the one left out. */
	kept: Slotted<BarRow>[];
	/** The slot of the line that counts the rows left out. */
	moreSlot: number;
	/** Whether any row has a value to draw. */
	drawn: boolean;
	/** How the rows' numbers are written: in full, or short; none when even short ones have no room. */
	write: Write | undefined;
	/** When two label gutters cannot fit, all the numbers share one column at the right. */
	valueColumn: boolean;
	/** Whether each row's gap from its goal follows its number: for every row with a goal, or for none. */
	gaps: boolean;
	/** Whether each row's name is written inside its bar: the frame's names are then the room a name has there. */
	inside: boolean;
	/**
	 * When the bars are read around a level: the axis under the rows, which counts from the
	 * level, and where a difference from the level sits on it.
	 */
	around?: { axis: ValueAxis; place: Place };
	/** The box the rows drawn take, down to the last of them. */
	plot: Box;
};

/** How a row's number is written. */
export type Write = (row: BarRow, value: number) => string;

/** The least width a cut name is given: a letter or two and its ellipsis. Narrower, it is left out. */
export const LEAST_NAME = 2 * TEXT.name.size;

/**
 * How far inside its bar a name starts: half the name's own height, so it sits as far from the
 * bar's left edge as from its top and its foot.
 */
export const INSET = TEXT.name.size / 2;

/** The room over rows read around a level, for the level's name: one line of the small grey words. */
export const LANE = NOTE_LINE;

/**
 * What ranked bars keep above and below their rows, and how tall a row may grow, by how they
 * are read: around a level, a line over the rows for its name and the axis under them; with the
 * names inside the bars, rows at the least height a row has, so about twice as many fit.
 */
export function rowRule(rows: readonly BarRow[], options: BarOptions, against: Against): RowRule {
	if (against.kind === "level") return { header: options, above: LANE, below: X_ROOM };
	return namesInside(options, rows, against)
		? { header: options, most: ROW.least }
		: { header: options };
}

/** A way of writing the rows' numbers: each row's number, and whether its gap from its goal follows it. */
type Way = { write: Write; gaps: boolean; column?: boolean };

/** The ways bars read from zero write their numbers, best first: in full, then short. */
const zeroWays = (measure: Measure): [Way, Way] => [
	{ write: (row, value) => textOf(row, value, measure), gaps: false },
	{ write: (_row, value) => measure.tick(value), gaps: false },
];

/**
 * The ways bars read around a level write their numbers: each row's signed difference from the
 * level, in full, then short. A share with no way to write points has no difference to write
 * (40% against 46% is not "6%"), so its bar carries its value, as from zero.
 */
function levelWays(level: number, says: Says): [Way, Way] {
	const [full, short] = zeroWays(says.measure);
	const signedIn =
		(form: "text" | "tick", own: Write): Write =>
		(row, value) => {
			const gap = signedOf(differenceOf({ value, level, form }, says));
			const amount = own(row, value);
			return gap === undefined ? amount : `${amount} (${gap})`;
		};
	return [
		{ write: signedIn("text", full.write), gaps: false },
		{ write: signedIn("tick", short.write), gaps: false },
	];
}

/**
 * The ways a chart's numbers may be written, best first, by what its bars are read against.
 * With a goal for each row the gap follows the number where there is room for it, in full and
 * then short; with none, the chart writes its numbers as one with no goal does.
 */
function waysOf(against: Against, says: Says): readonly [Way, ...Way[]] {
	if (against.kind === "level") return levelWays(against.level.value, says);
	const [full, short] = zeroWays(says.measure);
	return against.kind === "goal"
		? [{ ...full, gaps: true }, { ...short, gaps: true }, full, short]
		: [full, short];
}

/** A separate column can identify the side of the level only when its numbers carry a sign. */
const signedDifferences = (against: Against, says: Says) =>
	against.kind === "level" && (says.measure.share !== true || says.points !== undefined);

/** What the rows' numbers are written in: the room, how a gap reads, and whether they take both sides. */
type Room = {
	env: Env;
	says: Says;
	bothSides: boolean;
	signedDifferences: boolean;
	ways: readonly [Way, ...Way[]];
};

/**
 * How the rows' numbers are written, the frame they are written in, and where the bars run
 * between them: the first of the chart's ways whose widest has room; else its last (short) beside
 * shorter bars; else short beside the names cut to the room the numbers and the shortest bars
 * leave them; else, when that is too little for a cut name, short with the names left to the
 * tooltip and the table; else not at all.
 */
function writing(rows: readonly BarRow[], frame: RowFrame, at: Room) {
	const { env, bothSides } = at;
	const tried = (way: Way, framed: RowFrame, fewest?: number) => {
		const texts = rows.flatMap((row) => {
			if (row.value === null) return [];
			const number = way.write(row, row.value);
			return [way.gaps ? withGap(number, gapAfter(row, row.value, at.says)) : number];
		});
		const room = {
			env,
			bothSides: bothSides && way.column !== true,
			...(fewest === undefined ? {} : { least: fewest }),
		};
		return { way, frame: framed, reach: reachOf(framed, texts, room) };
	};
	const short = at.ways.at(-1) ?? at.ways[0];
	const tries = [...at.ways.map((way) => tried(way, frame)), tried(short, frame, LEAST_BARE_MARKS)];
	const fits = tries.find(({ reach }) => reach.fits);
	if (fits !== undefined) return fits;
	const unlabelled = { ...frame, names: 0, left: 0 };
	const ends = tried(short, unlabelled, LEAST_BARE_MARKS);
	const bare =
		at.signedDifferences && !ends.reach.fits
			? tried({ ...short, column: true }, unlabelled, LEAST_BARE_MARKS)
			: ends;
	if (!bare.reach.fits)
		return { way: undefined, frame, reach: reachOf(frame, [], { env, bothSides }) };
	// The names take what the numbers and the shortest bars leave, cut to it.
	const gap = frame.left - frame.names;
	const names = Math.min(
		frame.names,
		Math.floor(bare.reach.to - bare.reach.from - LEAST_BARE_MARKS - gap),
	);
	if (names < LEAST_NAME) return bare;
	return tried(bare.way, { ...frame, names, left: names + gap }, LEAST_BARE_MARKS);
}

/**
 * The share of the longer side's reach that the other side of a level is given at least: a
 * quarter, so the level reads as a line in the middle of the bars, never as the axis they all
 * stand on, and little of the plot is spent where no bar runs.
 */
const OTHER_SIDE = 1 / 4;

/**
 * The two ends an axis around a level reaches at least, as differences from the level: as far
 * as the rows reach on each side, and on the shorter side a share of the longer (`OTHER_SIDE`).
 * With every row on the level there is no reach to share: one each way.
 */
function sidesOf(differences: readonly number[]): [number, number] {
	const kept = differences.map((difference) => placeable(difference));
	const up = most(kept, 0);
	const down = -least(kept, 0);
	const far = Math.max(up, down);
	const part = placeable(far * OTHER_SIDE);
	// A reach too small to take a share of is given whole.
	const side = far === 0 ? 1 : part === 0 ? far : part;
	return [-Math.max(down, side), Math.max(up, side)];
}

/**
 * Where a value sits along a row and where the bars start: lengths from zero, with no room
 * spent on round ends; or, around a level, places on an axis that counts from the level, whose
 * numbers are written under the rows.
 */
function scaleOf(
	rows: readonly BarRow[],
	reach: Reach,
	at: { against: Against; measure: Measure },
): Pick<BarLayout, "x" | "base" | "around"> {
	if (at.against.kind !== "level") {
		const lengths = rows.flatMap((row) => [row.value ?? 0, row.against ?? 0]);
		const x = lengthsOn(lengths, reach.from, reach.to);
		return { x, base: x(0) };
	}
	const level = at.against.level.value;
	const differences = rows.flatMap((row) => (row.value === null ? [] : [row.value - level]));
	// The bars carry their own numbers, so the axis ends where the bars may, with no room spent
	// on round ends: it names the round differences inside.
	const axis = spanAxis(sidesOf(differences), {
		zero: "always",
		count: ticksAcross(reach.to - reach.from),
		reads: at.measure,
	});
	const place = placeOn(axis, reach.from, reach.to);
	return { x: (value) => place(value - level), base: place(0), around: { axis, place } };
}

/** Where the rows go and which of them are drawn. */
export function layoutOf(
	rows: readonly BarRow[],
	options: BarOptions,
	at: { env: Env; against: Against; says: Says },
): BarLayout {
	const { env, against, says } = at;
	const { focus } = options;
	const matters = (row: BarRow) => focus !== undefined && inFocus(row, focus);
	const inside = namesInside(options, rows, against);
	const named = rowFrame(
		rows.map((row) => row.label),
		{
			...rowRule(rows, options, against),
			labelsOf: (shown) => keptRows(rows, shown, matters).map((row) => row.label),
		},
		env,
	);
	// Inside their bars the names take no column: the bars start at the left edge.
	const { way, reach, frame } = writing(rows, inside ? { ...named, names: 0, left: 0 } : named, {
		env,
		says,
		bothSides: against.kind === "level" || anyBelow(rows),
		signedDifferences: signedDifferences(against, says),
		ways: waysOf(against, says),
	});
	const slots = slotted(rows, keptRows(rows, frame.shown, matters));
	// Over an axis, the line that counts the rows left out is inside the plot even when it comes
	// last: the axis's numbers go under it, never on it.
	const counted = against.kind === "level" && slots.kept.length < rows.length;
	const down = Math.max(slotsOf(slots.kept), counted ? slots.moreSlot + 1 : 0);
	return {
		// A name inside its bar may run on past the bar's end, as far as the bars may: to the numbers.
		frame: inside ? { ...frame, names: Math.max(0, reach.to - reach.from - INSET) } : frame,
		reach,
		...scaleOf(rows, reach, { against, measure: says.measure }),
		...slots,
		drawn: rows.some((row) => row.value !== null),
		write: way?.write,
		valueColumn: way?.column === true,
		gaps: way?.gaps === true,
		inside,
		plot: rowPlot(frame, reach, down),
	};
}
