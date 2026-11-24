import type { Box } from "../scene/types";
import { MARK } from "../theme";
import type { StackArrange } from "./stack-data";
import type { StackLayout } from "./stack-layout";
import type { Bar, Cell } from "./stack-split";

// Where each of a row's values is drawn. In a stack, a value's segment runs from where the
// values before it end to where it ends, on the one scale every row shares, so lengths compare
// down the rows; each segment after the first starts a parting of the surface late, as the
// parts chart parts its segments, and the bar ends exactly at its total. In shares the same,
// along the whole width. Side by side, each part has its own thin bar from zero at its own place
// in the row, the same in every row, so a part with no value leaves its place empty. A segment
// too thin for its parting keeps its end and gives up the gap before it.

/** A value drawn: its cell, its box, and whether it is its bar's first or last segment. */
export type Placed = { cell: Cell; box: Box; first: boolean; last: boolean };

/** The gap of surface between two segments: the parting of a whole's fills. */
const PARTING = MARK.parting;
/** The room between two parts' bars side by side. */
const HAIR = MARK.hair;
/** The least a segment with a value is drawn at, so a value is never drawn as nothing. */
const LEAST = MARK.least;

/** A row's segments, one after another from zero, each as long as its value along `x`. */
function stacked(bar: Bar, at: { layout: StackLayout; slot: number; share: boolean }): Placed[] {
	const { layout } = at;
	const cells = bar.cells.filter((c) => c.value !== null && c.value > 0);
	const whole = at.share ? bar.length : 1;
	const top = layout.frame.middle(at.slot) - layout.thick / 2;
	let sum = 0;
	return cells.map((cell, i) => {
		const from = layout.x(sum / whole);
		sum += cell.value ?? 0;
		const to = layout.x(sum / whole);
		// A segment too thin for the parting and its least width gives up some of the parting,
		// and one thinner than its least gives up all of it: every segment still ends where its
		// value does, so none runs into the next or past the bar's end.
		const start = i === 0 ? from : Math.max(from, Math.min(from + PARTING, to - LEAST));
		const box = { x: start, y: top, width: Math.max(0, to - start), height: layout.thick };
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
