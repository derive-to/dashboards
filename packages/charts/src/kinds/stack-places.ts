import type { Box } from "../scene/types";
import { MARK } from "../theme";
import type { StackArrange } from "./stack-data";
import type { StackLayout } from "./stack-layout";
import type { Bar, Cell } from "./stack-split";

// Where each of a row's values is drawn. In a stack, each value's segment is as long as its
// value on the one scale every row shares, so lengths compare down the rows and a part reads the
// same in every row; a parting of the surface comes after each segment but the last, so a bar
// runs past its total by its partings, and the scale leaves room for the most partings any row
// has (`partingsOf`). In shares, each row is a parts bar: its partings come out of the whole
// width first and its segments share the rest, in proportion to their shares. Side by side, each
// part has its own thin bar from zero at its own place in the row, the same in every row, so a
// part with no value leaves its place empty. A segment thinner than its least is drawn at its
// least, into the parting after it.

/** A value drawn: its cell, its box, and whether it is its bar's first or last segment. */
export type Placed = { cell: Cell; box: Box; first: boolean; last: boolean };

/** The gap of surface between two segments: the parting of a whole's fills. */
const PARTING = MARK.parting;
/** The room between two parts' bars side by side. */
const HAIR = MARK.hair;
/** The least a segment with a value is drawn at, so a value is never drawn as nothing. */
const LEAST = MARK.least;

/** A row's cells that have a segment: its values above zero. */
const segmented = (bar: Bar) => bar.cells.filter((c) => c.value !== null && c.value > 0);

/** The room a row's partings take: one after each segment but the last. */
const partingRoom = (bar: Bar) => PARTING * Math.max(0, bar.segments - 1);

/**
 * The room the scale of a stack leaves past its longest bar, for the most partings any row
 * has; none for shares, whose partings come out of each row's own width, or side by side.
 */
export const partingsOf = (bars: readonly Bar[], arrange: StackArrange) =>
	arrange === "stacked" ? bars.reduce((most, bar) => Math.max(most, partingRoom(bar)), 0) : 0;

/** Where a row's stacked bar ends: its total's length on the scale, and its partings past it. */
export const barEnd = (bar: Bar, layout: StackLayout) => layout.x(bar.length) + partingRoom(bar);

/**
 * A row's segments, one after another from zero, each as long as its value: on the scale, a
 * parting after each; as shares, in what is left of the whole width once its partings are out.
 */
function stacked(bar: Bar, at: { layout: StackLayout; slot: number; share: boolean }): Placed[] {
	const { layout } = at;
	const cells = segmented(bar);
	const zero = layout.x(0);
	const room = at.share ? layout.x(1) - zero - partingRoom(bar) : 0;
	// Where the values before a segment end, partings aside: on the scale, or as a share of the
	// row's values in the width its partings leave.
	const along = (sum: number) => (at.share ? zero + (sum / bar.length) * room : layout.x(sum));
	const top = layout.frame.middle(at.slot) - layout.thick / 2;
	let sum = 0;
	return cells.map((cell, i) => {
		const x = along(sum) + i * PARTING;
		sum += cell.value ?? 0;
		const width = along(sum) + i * PARTING - x;
		// One thinner than its least keeps its end and takes the rest from the parting before it;
		// a row's first, which has none, takes it from the parting after.
		const from = width >= LEAST || i === 0 ? x : x + width - LEAST;
		const box = { x: from, y: top, width: Math.max(LEAST, width), height: layout.thick };
		return { cell, box, first: i === 0, last: i === cells.length - 1 };
	});
}

/** A row's parts side by side, each a thin bar from zero at its part's place. */
function grouped(bar: Bar, at: { layout: StackLayout; slot: number }): Placed[] {
	const { layout } = at;
	const count = Math.max(1, bar.cells.length);
	const each = Math.max(0.5, (layout.thick - (count - 1) * HAIR) / count);
	const top = layout.frame.middle(at.slot) - layout.thick / 2;
	const zero = layout.x(0);
	return bar.cells.flatMap((cell, i) => {
		if (cell.value === null) return [];
		const end = layout.x(cell.value);
		// A pixel at least, as every bar lying down: a value of zero is a sliver, not nothing.
		const width = Math.max(1, Math.abs(end - zero));
		const x = cell.value >= 0 ? zero : zero - width;
		const box = { x, y: top + i * (each + HAIR), width, height: each };
		return [{ cell, box, first: true, last: true }];
	});
}

/** Where each of a row's values is drawn, by how the bars stand. */
export function placesOf(
	bar: Bar,
	at: { layout: StackLayout; slot: number; arrange: StackArrange },
): Placed[] {
	if (at.arrange === "grouped") return grouped(bar, at);
	return stacked(bar, { ...at, share: at.arrange === "share" });
}
