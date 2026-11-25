import { keyOf, pairKey } from "../data/rows";
import { addUp } from "../data/sum";
import type { Env, Header, Measure } from "../data/types";
import { contentBox } from "../layout/frame";
import { MORE_ROOM } from "../marks/more";
import type { Box } from "../scene/types";
import { LINE, MARK } from "../theme";
import { type Part, type Parted, textOf, undrawable } from "./treemap-data";
import { squarify } from "./treemap-squarify";

// Where a treemap's cells go. The parts are laid out largest first by the squarified layout, in
// the room under the header, and each cell is drawn a gap of the surface inside its own box, so
// two cells are always parted by that gap. A cell must be large enough for a pointer to find:
// when some would be smaller, the smallest parts are folded together into one Other cell, laid
// last, and as few are folded as leave every cell, Other too, large enough. Parts too small to
// find even together are not folded: Other would have to take a part with room of its own to be
// found, and hide it. They are left out, and the parts with room keep their cells. Under the
// cells, a line names the rows that are not drawn, when there are any.

/** The surface between two cells: the parting of a whole's fills. */
const GAP = MARK.parting;

/** The shorter side of the least cell a pointer can find, inside its gap. */
const FINDABLE = 12;

/** A cell as drawn: what it stands for, its value written, and the box it fills. */
export type Cell = {
	key: string;
	label: string;
	value: number;
	/** Its share of the whole, from 0 to 1. */
	share: number;
	text: string;
	/** The box it is drawn in, a half gap inside its share of the plot on every side. */
	box: Box;
	/** The parts an Other cell holds, largest first; none for a cell of one part. */
	held: readonly Part[];
};

/** The plot, the cells in it, which parts have a cell of their own, and where the line under it goes. */
export type TreemapLayout = {
	plot: Box;
	cells: Cell[];
	/** The parts drawn as cells of their own, largest first. */
	kept: readonly Part[];
	/** The parts folded into Other, largest first; none when every part has a cell. */
	folded: readonly Part[];
	/** The parts left out as too small to find even together, largest first. */
	small: readonly Part[];
	/** The middle of the line under the plot that names the rows not drawn; none when there are none. */
	foot: number | undefined;
	/** Whether any row has an area to draw. */
	drawn: boolean;
};

/** What the layout needs besides the rows: the header, the measure, and the name Other goes by. */
export type TreemapRule = { header: Header; measure: Measure; other: string };

/** Other's key: written in two parts (`pairKey`), as no plain label reads. */
const OTHER_KEY = pairKey("other", "");

/** A box with a half gap taken off every side, so two boxes that touch are parted by a whole gap. */
const inset = (box: Box): Box => ({
	x: box.x + GAP / 2,
	y: box.y + GAP / 2,
	width: Math.max(0, box.width - GAP),
	height: Math.max(0, box.height - GAP),
});

/**
 * Which parts have cells: the first `kept` have one of their own, and the rest are folded into
 * Other (`other`) or, with no Other, left out as too small.
 */
type Plan = { kept: number; other: boolean };

/** The weights of the first `kept` parts, and of Other holding the rest when any are left. */
function weightsOf(parts: readonly Part[], kept: number): number[] {
	const own = parts.slice(0, kept).map((part) => part.share);
	if (kept >= parts.length) return own;
	return [...own, addUp(parts.slice(kept), (part) => part.share)];
}

/**
 * How far under the least size a side may fall and still count: a millionth of a pixel, so a
 * cell laid exactly at the least size is not judged by the rounding of the sums it was laid from.
 */
const ROUNDING = 1e-6;

/** Whether a box is large enough for a pointer to find, inside its gap. */
const large = (box: Box) => Math.min(box.width, box.height) - GAP >= FINDABLE - ROUNDING;

/** Whether every cell is large enough to find when the first `kept` parts have cells of their own. */
const findable = (parts: readonly Part[], kept: number, plot: Box) =>
	squarify(weightsOf(parts, kept), plot).every((box) => large(box));

/**
 * Whether the first `kept` parts can stand with the rest left out: each is large enough to find
 * beside the rest at their true shares, so it is the rest that are too small and not the plot
 * that is too full, and each is large enough still when laid without them.
 */
function standsAlone(parts: readonly Part[], kept: number, plot: Box): boolean {
	const own = parts.slice(0, kept).map((part) => part.share);
	const beside = squarify(weightsOf(parts, kept), plot).slice(0, kept);
	return beside.every((box) => large(box)) && squarify(own, plot).every((box) => large(box));
}

/**
 * How many parts have cells of their own: all of them when every cell can be found; else the
 * most that leave every cell, Other too, large enough, found by halving. Other always holds two
 * parts or more, since Other of one part is that part's cell under another name. A plot with
 * room for no cell of its own keeps none, and Other is the whole of it.
 */
function keptCount(parts: readonly Part[], plot: Box): number {
	if (findable(parts, parts.length, plot)) return parts.length;
	// No more cells than the plot has room for at the least size: it bounds the search.
	const room = Math.floor((plot.width * plot.height) / (FINDABLE + GAP) ** 2);
	let low = 0;
	let high = Math.max(0, Math.min(parts.length - 2, room));
	while (low < high) {
		const middle = Math.ceil((low + high) / 2);
		if (findable(parts, middle, plot)) low = middle;
		else high = middle - 1;
	}
	return low;
}

/**
 * How many parts keep cells when the rest are left out as too small: the most past `folded`
 * that stand alone (`standsAlone`), found by halving; `folded` when none do. One part may be
 * left out alone: it is named under the plot, not drawn under another name.
 */
function aloneCount(parts: readonly Part[], folded: number, plot: Box): number {
	let low = folded;
	let high = parts.length - 1;
	while (low < high) {
		const middle = Math.ceil((low + high) / 2);
		if (standsAlone(parts, middle, plot)) low = middle;
		else high = middle - 1;
	}
	return low;
}

/**
 * Which parts have cells. Every part, when each can be found. Else as few folded into Other as
 * leave every cell large enough, unless more parts can keep cells of their own with the rest
 * left out: then the rest are too small to find even together, and Other could be found only
 * by taking a part that has room.
 */
function planOf(parts: readonly Part[], plot: Box): Plan {
	const folded = keptCount(parts, plot);
	if (folded >= parts.length) return { kept: folded, other: false };
	const alone = aloneCount(parts, folded, plot);
	return alone > folded ? { kept: alone, other: false } : { kept: folded, other: true };
}

/** The cells of the parts kept, and of Other holding the rest when they are folded, each in its box. */
function cellsOf(parts: readonly Part[], plan: Plan, at: { plot: Box; rule: TreemapRule }): Cell[] {
	const { measure, other } = at.rule;
	const { kept } = plan;
	const shown = plan.other ? parts : parts.slice(0, kept);
	const boxes = squarify(weightsOf(shown, kept), at.plot);
	const own = parts.slice(0, kept).map(
		(part, i): Cell => ({
			key: keyOf(part),
			label: part.label,
			value: part.value,
			share: part.share,
			text: textOf(part, part.value, measure),
			box: inset(boxes[i] ?? at.plot),
			held: [],
		}),
	);
	const held = plan.other ? parts.slice(kept) : [];
	if (held.length === 0) return own;
	const value = addUp(held, (part) => part.value);
	const share = addUp(held, (part) => part.share);
	const box = inset(boxes[kept] ?? at.plot);
	return [
		...own,
		{ key: OTHER_KEY, label: other, value, share, text: measure.text(value), box, held },
	];
}

/** The plot with room under it for the line that names what is not drawn, when there is one. */
const plotOf = (content: Box, foot: boolean): Box =>
	foot ? { ...content, height: Math.max(0, content.height - MORE_ROOM) } : content;

/**
 * Where the cells go, which parts are folded into Other or left out, and where the line under
 * them goes. The line takes room from the plot, and whether parts are left out as too small
 * depends on the plot: a plan that leaves some out with no line to name them is laid again in
 * the plot with the line's room taken.
 */
export function layoutOf(data: Parted, rule: TreemapRule, env: Env): TreemapLayout {
	const content = contentBox(env, rule.header);
	const { parts } = data;
	const undrawn = undrawable(data).length > 0;
	const first = planOf(parts, plotOf(content, undrawn));
	const leaves = (plan: Plan) => !plan.other && plan.kept < parts.length;
	const lined = undrawn || leaves(first);
	const plot = plotOf(content, lined);
	const plan = lined === undrawn ? first : planOf(parts, plot);
	const named = undrawn || leaves(plan);
	return {
		plot,
		cells: cellsOf(parts, plan, { plot, rule }),
		kept: parts.slice(0, plan.kept),
		folded: plan.other ? parts.slice(plan.kept) : [],
		small: plan.other ? [] : parts.slice(plan.kept),
		foot: named ? plot.y + plot.height + MORE_ROOM - LINE.tick / 2 : undefined,
		drawn: parts.length > 0,
	};
}
