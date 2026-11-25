import { exactText, readingOf } from "../data/digits";
import { keyOf, OTHER_KEY } from "../data/rows";
import { addUp } from "../data/sum";
import type { Env, Header, Measure } from "../data/types";
import type { AllWords } from "../data/words";
import { contentBox } from "../layout/frame";
import { MORE_ROOM } from "../marks/more";
import type { Box } from "../scene/types";
import { isolated } from "../text/bidi";
import { LINE, MARK } from "../theme";
import { type Part, type Parted, textOf, undrawable } from "./treemap-data";
import { squarify } from "./treemap-squarify";

// Where a treemap's cells go. The parts are laid out largest first by the squarified layout, in
// the room under the header, and each cell is drawn a gap of the surface inside its own box, so
// two cells are always parted by that gap. A cell must be large enough for a pointer to find:
// when some would be smaller, the smallest parts are folded together into one Other cell, laid
// last, and as few are folded as leave every cell, Other too, large enough. A host's own Other
// is never a cell of its own: it is the Other cell, under its own name, and holds whatever is
// folded. Parts too small to find even together are not folded: Other would have to take a part
// with room of its own to be found, and hide it. They are left out (a host's Other too small to
// find with them), and the parts with room keep their cells. Under the cells, a line names the
// rows that are not drawn, when there are any.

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
	/** Whether it is Other: drawn in the quiet grey. */
	other: boolean;
	/**
	 * The parts an Other cell holds besides the host's own Other it is named by, largest first;
	 * none for a cell of one part.
	 */
	held: readonly Part[];
	/** A longer name it says when that fits whole: the chart's own Other with how many it holds. */
	long?: string;
};

/** The plot, the cells in it, which parts have a cell of their own, and where the line under it goes. */
export type TreemapLayout = {
	plot: Box;
	cells: Cell[];
	/** The parts drawn as cells of their own, largest first. */
	kept: readonly Part[];
	/**
	 * What the Other cell holds: the host's own Others, then the parts folded into it, largest
	 * first; none when there is no Other.
	 */
	folded: readonly Part[];
	/** What is left out as too small to find even together: the host's own Others, then parts, largest first. */
	small: readonly Part[];
	/** The middle of the line under the plot that names the rows not drawn; none when there are none. */
	foot: number | undefined;
	/** Whether any row has an area to draw. */
	drawn: boolean;
};

/** What the layout needs besides the rows: the header, the measure, and the words Other goes by. */
export type TreemapRule = {
	header: Header;
	measure: Measure;
	words: Pick<AllWords, "other" | "holds" | "otherPlus">;
};

/** A box with a half gap taken off every side, so two boxes that touch are parted by a whole gap. */
const inset = (box: Box): Box => ({
	x: box.x + GAP / 2,
	y: box.y + GAP / 2,
	width: Math.max(0, box.width - GAP),
	height: Math.max(0, box.height - GAP),
});

/**
 * Which parts have cells: the first `kept` have one of their own, and the rest, with the host's
 * own Others, are folded into Other (`other`) or left out as too small.
 */
type Plan = { kept: number; other: boolean };

/**
 * The rows above zero as they are laid: the parts, largest first, and the host's own Others,
 * which only Other holds; and a share of their whole, which Other's is worked out by.
 */
type Laid = Pick<Parted, "parts" | "hosted" | "share" | "rest">;

/** What has no cell of its own past the first `kept` parts: the host's own Others, then the rest of the parts. */
const restOf = (laid: Laid, kept: number) => [...laid.hosted, ...laid.parts.slice(kept)];

/**
 * The weights of the first `kept` parts, and of Other holding the rest when any are left: their
 * shares added up once a list (`Parted.rest`), so a try costs the parts it keeps, not all.
 */
function weightsOf(laid: Laid, kept: number): number[] {
	const own = laid.parts.slice(0, kept).map((part) => part.share);
	const left = laid.hosted.length + Math.max(0, laid.parts.length - kept);
	return left === 0 ? own : [...own, laid.rest[Math.min(kept, laid.parts.length)] ?? 0];
}

/**
 * How far under the least size a side may fall and still count: a millionth of a pixel, so a
 * cell laid exactly at the least size is not judged by the rounding of the sums it was laid from.
 */
const ROUNDING = 1e-6;

/** Whether a box is large enough for a pointer to find, inside its gap. */
const large = (box: Box) => Math.min(box.width, box.height) - GAP >= FINDABLE - ROUNDING;

/** Whether every cell is large enough to find when the first `kept` parts have cells of their own. */
const findable = (laid: Laid, kept: number, plot: Box) =>
	squarify(weightsOf(laid, kept), plot).every((box) => large(box));

/**
 * Whether the first `kept` parts can stand with the rest left out: each is large enough to find
 * beside the rest at their true shares, so it is the rest that are too small and not the plot
 * that is too full, and each is large enough still when laid without them.
 */
function standsAlone(laid: Laid, kept: number, plot: Box): boolean {
	const own = laid.parts.slice(0, kept).map((part) => part.share);
	const beside = squarify(weightsOf(laid, kept), plot).slice(0, kept);
	return beside.every((box) => large(box)) && squarify(own, plot).every((box) => large(box));
}

/**
 * How many parts have cells of their own: all of them when every cell can be found; else the
 * most that leave every cell, Other too, large enough, found by halving. Other always holds two
 * parts or more, or a host's own Other and a part, since Other of one part is that part's cell
 * under another name. A plot with room for no cell of its own keeps none, and Other is the
 * whole of it.
 */
function keptCount(laid: Laid, plot: Box): number {
	const { parts } = laid;
	if (findable(laid, parts.length, plot)) return parts.length;
	// No more cells than the plot has room for at the least size: it bounds the search.
	const room = Math.floor((plot.width * plot.height) / (FINDABLE + GAP) ** 2);
	const least = laid.hosted.length > 0 ? 1 : 2;
	let low = 0;
	let high = Math.max(0, Math.min(parts.length - least, room));
	while (low < high) {
		const middle = Math.ceil((low + high) / 2);
		if (findable(laid, middle, plot)) low = middle;
		else high = middle - 1;
	}
	return low;
}

/**
 * How many parts keep cells when the rest are left out as too small: the most past `folded`
 * that stand alone (`standsAlone`), found by halving; `folded` when none do. One part may be
 * left out alone: it is named under the plot, not drawn under another name. With a host's own
 * Other, every part may keep its cell, and the host's Other alone is left out.
 */
function aloneCount(laid: Laid, folded: number, plot: Box): number {
	let low = folded;
	let high = laid.parts.length - (laid.hosted.length > 0 ? 0 : 1);
	while (low < high) {
		const middle = Math.ceil((low + high) / 2);
		if (standsAlone(laid, middle, plot)) low = middle;
		else high = middle - 1;
	}
	return low;
}

/**
 * Which parts have cells. Every part, when each can be found, and Other the host's own Others
 * when it gave any. Else as few folded into Other as leave every cell large enough, unless more
 * parts can keep cells of their own with the rest left out: then the rest are too small to find
 * even together, and Other could be found only by taking a part that has room.
 */
function planOf(laid: Laid, plot: Box): Plan {
	const folded = keptCount(laid, plot);
	if (folded >= laid.parts.length) return { kept: folded, other: laid.hosted.length > 0 };
	const alone = aloneCount(laid, folded, plot);
	return alone > folded ? { kept: alone, other: false } : { kept: folded, other: true };
}

/** A part's own cell, in its box. */
const ownCell = (part: Part, at: { box: Box; measure: Measure }): Cell => ({
	key: keyOf(part),
	label: part.label,
	value: part.value,
	share: part.share,
	text: textOf(part, part.value, at.measure),
	box: inset(at.box),
	other: false,
	held: [],
});

/**
 * The Other cell, holding the rest, in its box. Named by the host's first Other when it gave
 * one ("Other", "Other +3" with the parts it took), its key that row's; else by the chart's own
 * word, saying how many it holds where that fits ("Other (16)"), keyed as no row is.
 */
function otherCell(rest: readonly Part[], at: { box: Box; laid: Laid; rule: TreemapRule }): Cell {
	const { measure, words } = at.rule;
	const [host] = at.laid.hosted;
	const held = rest.filter((part) => part !== host).toSorted((a, b) => b.value - a.value);
	// Other's value is its parts' added up, and its share that sum's, as a reader works it out.
	const sum = readingOf(rest);
	const { value } = sum;
	const share = at.laid.share(sum) ?? addUp(rest, (part) => part.share);
	const named = { box: inset(at.box), value, share, other: true, held };
	const text = exactText(value, sum.digits, measure);
	if (host === undefined)
		return { ...named, key: OTHER_KEY, label: words.other, text, long: words.holds(held.length) };
	return {
		...named,
		key: keyOf(host),
		label: held.length === 0 ? host.label : words.otherPlus(isolated(host.label), held.length),
		text: held.length === 0 ? textOf(host, value, measure) : text,
	};
}

/** The cells of the parts kept, and of Other holding the rest when they are folded, each in its box. */
function cellsOf(laid: Laid, plan: Plan, at: { plot: Box; rule: TreemapRule }): Cell[] {
	const { kept } = plan;
	const weights = plan.other
		? weightsOf(laid, kept)
		: laid.parts.slice(0, kept).map((part) => part.share);
	const boxes = squarify(weights, at.plot);
	const own = laid.parts
		.slice(0, kept)
		.map((part, i) => ownCell(part, { box: boxes[i] ?? at.plot, measure: at.rule.measure }));
	const rest = plan.other ? restOf(laid, kept) : [];
	if (rest.length === 0) return own;
	return [...own, otherCell(rest, { box: boxes[kept] ?? at.plot, laid, rule: at.rule })];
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
	const { parts, hosted } = data;
	const undrawn = undrawable(data).length > 0;
	const first = planOf(data, plotOf(content, undrawn));
	const leaves = (plan: Plan) => !plan.other && restOf(data, plan.kept).length > 0;
	const lined = undrawn || leaves(first);
	const plot = plotOf(content, lined);
	const plan = lined === undrawn ? first : planOf(data, plot);
	const named = undrawn || leaves(plan);
	const rest = restOf(data, plan.kept);
	return {
		plot,
		cells: cellsOf(data, plan, { plot, rule }),
		kept: parts.slice(0, plan.kept),
		folded: plan.other ? rest : [],
		small: plan.other ? [] : rest,
		foot: named ? plot.y + plot.height + MORE_ROOM - LINE.tick / 2 : undefined,
		drawn: parts.length + hosted.length > 0,
	};
}
