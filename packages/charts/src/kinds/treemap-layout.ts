import { keyOf, pairKey } from "../data/rows";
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
// last, and as few are folded as leave every cell, Other too, large enough. Under the cells, a
// line names the rows that have no area to draw, when there are any.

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
	/** The middle of the line under the plot that names the rows with no area; none when there are none. */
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

/** The weights of the first `kept` parts, and of Other holding the rest when any are left. */
function weightsOf(parts: readonly Part[], kept: number): number[] {
	const own = parts.slice(0, kept).map((part) => part.share);
	if (kept >= parts.length) return own;
	return [...own, parts.slice(kept).reduce((sum, part) => sum + part.share, 0)];
}

/** Whether every cell is large enough to find when the first `kept` parts have cells of their own. */
const findable = (parts: readonly Part[], kept: number, plot: Box) =>
	squarify(weightsOf(parts, kept), plot).every(
		(box) => Math.min(box.width, box.height) - GAP >= FINDABLE,
	);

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

/** The cells of the parts kept, and of Other holding the rest, each in its box. */
function cellsOf(
	parts: readonly Part[],
	kept: number,
	at: { plot: Box; rule: TreemapRule },
): Cell[] {
	const { measure, other } = at.rule;
	const boxes = squarify(weightsOf(parts, kept), at.plot);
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
	const held = parts.slice(kept);
	if (held.length === 0) return own;
	const value = held.reduce((sum, part) => sum + part.value, 0);
	const share = held.reduce((sum, part) => sum + part.share, 0);
	const box = inset(boxes[kept] ?? at.plot);
	return [
		...own,
		{ key: OTHER_KEY, label: other, value, share, text: measure.text(value), box, held },
	];
}

/** Where the cells go, which parts are folded into Other, and where the line under them goes. */
export function layoutOf(data: Parted, rule: TreemapRule, env: Env): TreemapLayout {
	const content = contentBox(env, rule.header);
	const foot = undrawable(data).length > 0 ? MORE_ROOM : 0;
	const plot = { ...content, height: Math.max(0, content.height - foot) };
	const { parts } = data;
	const kept = keptCount(parts, plot);
	const bottom = plot.y + plot.height;
	return {
		plot,
		cells: cellsOf(parts, kept, { plot, rule }),
		kept: parts.slice(0, kept),
		folded: parts.slice(kept),
		foot: foot > 0 ? bottom + MORE_ROOM - LINE.tick / 2 : undefined,
		drawn: parts.length > 0,
	};
}
