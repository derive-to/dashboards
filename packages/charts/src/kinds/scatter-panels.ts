import type { Env } from "../data/types";
import { type AllWords, wordsOf } from "../data/words";
import { aroundHeight, contentBox, LEAST_PLOT } from "../layout/frame";
import { gutterOf, tickTexts, X_ROOM } from "../marks/axes";
import { MORE_ROOM } from "../marks/more";
import { type Place, placeOn, tickCount, ticksAcross, type ValueAxis } from "../scale/value";
import type { Box } from "../scene/types";
import { widest } from "../text/measure";
import { LINE, SPACE, TEXT } from "../theme";
import {
	around,
	cellOf,
	cellWidth,
	columnsOf,
	PANEL,
	panelGrid,
	rowsHeight,
} from "./multiples-grid";
import { DOT, type Placed, type PointSet, setsOf } from "./scatter-data";
import { type Fitted, fitReach, fitsOf, rText } from "./scatter-fit";
import {
	axisOf,
	BOTTOM,
	type CornerWord,
	cornerWords,
	dotsOf,
	insetOf,
	inside,
	type Look,
	lookOf,
	NAME_ROOM,
	reach,
	type ScatterDot,
	type ScatterRule,
} from "./scatter-layout";

// Where a scatter's small panels go: one panel for each group, in the order the groups are
// given, the points in no group last, all on one x scale and one y scale, so a reader asks
// whether the picture is the same in every group. The panels stand in the grid small multiples
// stand in (`multiples-grid.ts`): the width says how many across, the height how many rows fit,
// and the height asked for (`natural`) is the one at which every group has a panel. Each panel
// is named over its plot, with how many points it holds and, for a straight fit, its r. Only
// the left column writes y's numbers and only the lowest panels x's. When not every group has a
// panel, those of the most points are drawn, in their given order, and the rest are named. A
// known gap: the points of a panel left out have no dot, and so no stop.

/** What stands beside a panel's name: its count and its line's r, its count alone, or nothing. */
type Aside = "all" | "count" | "none";

/** How the panels' heads are written: on one line or two, and what stands beside each name. */
export type Heads = { lines: 1 | 2; aside: Aside };

/** One panel: its set of points and their fit, its place, its scales, and what it writes. */
export type ScatterPanel = {
	set: PointSet;
	name: string;
	/** What is written beside the name; none when the panels have no room for it. */
	aside: string | undefined;
	cell: Box;
	/** Where the name and what is beside it sit, over the plot. */
	head: Box;
	plot: Box;
	x: Place;
	y: Place;
	/** Whether this panel writes y's numbers (the left column), and x's (it has no panel under it). */
	ticks: boolean;
	under: boolean;
	dots: ScatterDot[];
	fit: Fitted | undefined;
	/** The corners' words, written in the first panel alone: every panel's corners are the same. */
	corners: CornerWord[];
};

export type PanelsLayout = {
	panels: ScatterPanel[];
	/** Every set of points, drawn or not, and the fit of each. */
	sets: PointSet[];
	fits: Fitted[];
	/** The box around every panel's plot. */
	plot: Box;
	/** The room the panels share: the axes' names stand over and under it. */
	room: Box;
	xAxis: ValueAxis;
	yAxis: ValueAxis;
	look: Look;
	heads: Heads;
	/** The middle of the line that names the panels left out. */
	moreY: number;
	/** The height at which every set has a panel at its best shape; none with no room across. */
	natural: number | undefined;
};

/**
 * The room a panel's head keeps over its plot, past its lines: four pixels, as small multiples
 * keep, so the head reads as the panel's title and not as a label on its top grid line.
 */
const HEAD_GAP = 4;
const headRoom = (lines: 1 | 2) => lines * LINE.name + HEAD_GAP;

/** What a set's panel is called: its group's name, or the words for the points in none. */
const nameOf = (set: PointSet, words: AllWords) => set.group ?? words.scatter.ungrouped;

/** What stands beside a panel's name, in one of its forms. */
function asideOf(
	fit: Fitted | undefined,
	count: number,
	at: { aside: Aside; words: AllWords },
): string | undefined {
	const { panel } = at.words.scatter;
	if (at.aside === "all") return panel(count, rText(fit?.r));
	return at.aside === "count" ? panel(count) : undefined;
}

/**
 * How the heads are written in panels so wide. What stands beside the names is written for
 * every panel or for none: the count and the line's r where each panel's fits, else the count
 * alone, else nothing. A name and what is beside it share a line where every panel's do, else
 * every head takes two, so the plots stay in line.
 */
function headsOf(
	sets: readonly PointSet[],
	fits: readonly Fitted[],
	at: { width: number; env: Env },
): Heads {
	const { env, width } = at;
	const words = wordsOf(env);
	const wide = (aside: Aside) =>
		sets.map((set, i) =>
			env.measure(asideOf(fits[i], set.at.length, { aside, words }) ?? "", TEXT.tick),
		);
	const aside = (["all", "count"] as const).find((one) => wide(one).every((w) => w <= width));
	if (aside === undefined) return { lines: 1, aside: "none" };
	const names = sets.map((set) => env.measure(nameOf(set, words), TEXT.name));
	const beside = wide(aside).every((w, i) => (names[i] ?? 0) + SPACE.names + w <= width);
	return { lines: beside ? 1 : 2, aside };
}

/**
 * What the panels are placed by before the height has a say: the sets and their fits, both
 * axes, the room for the grid, how many panels across, the room a panel keeps each side of its
 * plot for the numbers under it, and its heads. `roomy` is whether there is a panel to draw and
 * room across for a plot worth reading.
 */
type Frame = {
	sets: PointSet[];
	fits: Fitted[];
	xAxis: ValueAxis;
	yAxis: ValueAxis;
	gutter: number;
	whole: Box;
	columns: number;
	pad: { left: number; right: number };
	plot: number;
	heads: Heads;
	roomy: boolean;
};

/** What a frame is made for: the room, about how many ticks up the side, and the columns when they are settled. */
type FrameAt = { env: Env; count: number; columns?: number };

/** The widest a set's name or what stands beside it is, whole: what a panel is wide enough for, where the width allows. */
function widestHead(sets: readonly PointSet[], fits: readonly Fitted[], env: Env): number {
	const words = wordsOf(env);
	const names = sets.map((set) => nameOf(set, words));
	const asides = sets.map(
		(set, i) => asideOf(fits[i], set.at.length, { aside: "all", words }) ?? "",
	);
	return Math.max(widest(names, TEXT.name, env.measure), widest(asides, TEXT.tick, env.measure));
}

/**
 * The frame for a y axis of about `count` ticks. One x axis and one y axis hold every point,
 * every level and every fit, whichever panel they are in. A panel keeps room each side of its
 * plot for half of the first and the last number under it, so no number reaches into the gap
 * beside the panel or past the picture's edge.
 */
function frameOf(placed: readonly Placed[], rule: ScatterRule, at: FrameAt): Frame {
	const { env } = at;
	const refs = rule.references ?? {};
	const sets = setsOf(placed);
	const fits = fitsOf(placed, sets, rule.fit);
	const ys = [...placed.map((p) => p.y), ...fitReach(fits)];
	const yAxis = axisOf(reach(ys, refs.y), rule.y, at.count);
	const gutter = gutterOf(yAxis, rule.y, env.measure);
	const content = contentBox(env, rule);
	const whole = {
		x: gutter,
		y: content.y + NAME_ROOM,
		width: Math.max(1, env.width - gutter),
		height: content.height - NAME_ROOM - BOTTOM,
	};
	const name = widestHead(sets, fits, env);
	const columns = at.columns ?? columnsOf(sets.length, whole.width, { name });
	const width = cellWidth(whole.width, columns);
	const xs = placed.map((p) => p.x);
	const xAxis = axisOf(reach(xs, refs.x), rule.x, ticksAcross(width));
	const xText = tickTexts(xAxis, rule.x);
	const half = (value: number | undefined) =>
		value === undefined ? 0 : env.measure(xText(value), TEXT.tick) / 2;
	const edge = insetOf(DOT);
	const pad = {
		left: Math.max(0, Math.ceil(half(xAxis.ticks[0]) - edge)),
		right: Math.max(0, Math.ceil(half(xAxis.ticks.at(-1)) - edge)),
	};
	const plot = width - pad.left - pad.right;
	const heads = headsOf(sets, fits, { width, env });
	const roomy = sets.length > 0 && plot >= LEAST_PLOT;
	return { sets, fits, xAxis, yAxis, gutter, whole, columns, pad, plot, heads, roomy };
}

/**
 * The sets that get a panel when only `shown` fit, each with its place among them all: those of
 * the most points (the first of equals first), in the order given.
 */
const keptOf = (sets: readonly PointSet[], shown: number) =>
	sets
		.map((set, at) => ({ set, at }))
		.toSorted((a, b) => b.set.at.length - a.set.at.length || a.at - b.at)
		.slice(0, shown)
		.toSorted((a, b) => a.at - b.at);

/** The panels placed in the room they share, and how their dots are drawn. */
type Placement = { panels: ScatterPanel[]; room: Box; look: Look };

/** A plot of no room: what is asked how dots are drawn when no panel is. */
const NO_PLOT = { x: 0, y: 0, width: 1, height: 1 };

/**
 * The panels' places in a frame: none with nothing to draw, or no room for a head over a plot.
 * The dots are drawn alike in every panel (one widest dot, sizes on one scale), and each panel
 * places them by the two axes they all share.
 */
function placedIn(
	frame: Frame,
	placed: readonly Placed[],
	at: { rule: ScatterRule; env: Env },
): Placement {
	const { whole, sets, heads, pad } = frame;
	const { rule, env } = at;
	const head = headRoom(heads.lines);
	const across = { columns: frame.columns, head };
	const all = panelGrid(sets.length, whole, across);
	const cut = all.shown < sets.length;
	// When not every set has a panel, the line that names the rest takes room under them.
	const room = cut ? { ...whole, height: whole.height - MORE_ROOM } : whole;
	const grid = cut ? panelGrid(sets.length, room, across) : all;
	if (!frame.roomy || room.height < head + PANEL.lowest)
		return { panels: [], room: whole, look: lookOf(placed, rule, NO_PLOT) };
	const tall = Math.max(1, grid.height - head);
	const look = lookOf(placed, rule, { ...NO_PLOT, width: frame.plot, height: tall });
	const edge = insetOf(look.biggest);
	const words = wordsOf(env);
	const panels = keptOf(sets, grid.shown).map(({ set, at: own }, i): ScatterPanel => {
		const cell = cellOf(grid, room, i);
		const first = i % grid.columns === 0;
		const left = first ? cell.x - frame.gutter : cell.x;
		const plot = { x: cell.x + pad.left, y: cell.y + head, width: frame.plot, height: tall };
		const x = placeOn(frame.xAxis, plot.x + edge, plot.x + plot.width - edge);
		const y = placeOn(frame.yAxis, plot.y + plot.height - edge, plot.y + edge);
		const fit = frame.fits[own];
		return {
			set,
			name: nameOf(set, words),
			aside: asideOf(fit, set.at.length, { aside: heads.aside, words }),
			cell,
			head: {
				x: left,
				y: cell.y,
				width: cell.x + cell.width - left,
				height: heads.lines * LINE.name,
			},
			plot,
			x,
			y,
			ticks: first,
			under: i + grid.columns >= grid.shown,
			dots: dotsOf(placed, look, { x, y }, set.at),
			fit,
			corners: i === 0 ? cornerWords(inside(plot, edge), rule, { x, y, env }) : [],
		};
	});
	return { panels, room, look };
}

/**
 * The height the panels ask for in a frame: the header and the source, the axes' names, every
 * set's panel at its best shape, and the numbers under the lowest. None with no room across.
 */
const naturalIn = (frame: Frame, rule: ScatterRule) =>
	frame.roomy
		? aroundHeight(rule) +
			NAME_ROOM +
			BOTTOM +
			rowsHeight(frame.sets.length, {
				columns: frame.columns,
				head: headRoom(frame.heads.lines),
				plot: frame.plot,
			})
		: undefined;

/**
 * The height a scatter's panels ask for, worked out from the width alone and without placing a
 * panel: the frame of the fewest ticks, which the columns and the height asked for are taken
 * from.
 */
export const naturalOf = (placed: readonly Placed[], rule: ScatterRule, env: Env) =>
	naturalIn(frameOf(placed, rule, { env, count: tickCount(0) }), rule);

/**
 * The panels' places. How many ticks a panel has room for depends on its height, and the room
 * across on how wide the ticks' numbers are; so the panels are placed with the fewest ticks
 * first, then with as many as that height has room for, in the same columns. The columns and
 * the height asked for are the first frame's, which the height given has no say in.
 */
export function panelsOf(placed: readonly Placed[], rule: ScatterRule, env: Env): PanelsLayout {
	const first = frameOf(placed, rule, { env, count: tickCount(0) });
	const fewest = placedIn(first, placed, { rule, env });
	const count = tickCount(fewest.panels[0]?.plot.height ?? 0);
	const frame =
		count === tickCount(0) ? first : frameOf(placed, rule, { env, count, columns: first.columns });
	const more = frame === first ? fewest : placedIn(frame, placed, { rule, env });
	const [used, chosen] = more.panels.length === 0 ? [first, fewest] : [frame, more];
	const { panels, room } = chosen;
	return {
		panels,
		sets: used.sets,
		fits: used.fits,
		plot: around(
			panels.map((p) => p.plot),
			room,
		),
		room,
		xAxis: used.xAxis,
		yAxis: used.yAxis,
		look: chosen.look,
		heads: used.heads,
		moreY: room.y + room.height + X_ROOM + LINE.tick + MORE_ROOM / 2,
		natural: naturalIn(first, rule),
	};
}

/** The sets with no panel, by key and name, in the order given: what the picture names as not shown. */
export function panelsLeft(layout: PanelsLayout, env: Env): { key: string; label: string }[] {
	const words = wordsOf(env);
	const drawn = new Set(layout.panels.map((panel) => panel.set));
	return layout.sets.flatMap((set) =>
		drawn.has(set) ? [] : [{ key: set.key, label: nameOf(set, words) }],
	);
}
