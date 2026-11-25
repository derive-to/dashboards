import { type Kept, once } from "../data/remember";
import type { Env, Header, Measure } from "../data/types";
import { contentBox, LEAST_PLOT } from "../layout/frame";
import { tickTexts, X_ROOM } from "../marks/axes";
import { widestReach } from "../marks/dot";
import { MORE_ROOM } from "../marks/more";
import { type Place, placeOn, ticksAcross, type ValueAxis, valueAxis } from "../scale/value";
import type { Box } from "../scene/types";
import { LINE, SPACE, TEXT } from "../theme";
import { namesWidth, type RowFrame } from "./row-chart";
import { type Band, BETWEEN, LANE, LEAST_ROW } from "./swarm-bands";
import { grouped, type Placed, rowsOf, type SwarmRow } from "./swarm-data";
import type { Sizing } from "./swarm-key";
import { medianNotes, mediansWritable } from "./swarm-names";
import { dotsOf, type SwarmDot, widestRadius } from "./swarm-place";

// Where a swarm goes. Its rows lie one under another, each a lane for the median's words over
// the pile its dots lie in (every row's lane is given up when that lets each point keep its own
// dot, or when a median's words cannot be written across at all), each as tall as its pile
// needs, the room left over shared out by need (`swarm-bands.ts`); with groups, the groups'
// names stand in a column at the left, each at its row's real middle. One value axis runs along
// the bottom under every row: its hairlines up through all of them, its numbers under the
// last, and under those a line of small words (what the dashed lines are when they go unnamed,
// what each dot stands for and what was not drawn at the left, the measure's name at the
// right). When the rows do not all fit at their least height, the first that do are drawn and
// a line under the axis names the rest. The value axis stops short of the plot's ends by the
// widest dot's reach, so a dot at an end is drawn whole.

/** What the layout reads of a swarm's options: its header, its measures, and the points that stand alone. */
export type SwarmRule = Header & {
	measure: Measure;
	size?: Measure | undefined;
	focus: ReadonlySet<string> | undefined;
	ends: boolean;
	/** False when the rows keep no lane for the median's words, whatever room there is. */
	lanes?: boolean;
};

export type SwarmLayout = {
	frame: RowFrame;
	/** Whether the points fall into rows by group, each named at the left. */
	grouped: boolean;
	/** Every row, and those drawn, top to bottom, the slot of each its place among them. */
	rows: readonly SwarmRow[];
	kept: readonly SwarmRow[];
	axis: ValueAxis;
	x: Place;
	plot: Box;
	/** For each row drawn: the box its dots lie in, under its lane. */
	piles: readonly Box[];
	/** For each row drawn: its whole box, its lane and its pile. */
	bands: readonly Box[];
	/** How tall every row's lane for the median's words is: none when they are not written. */
	lane: number;
	dots: readonly SwarmDot[];
	/** How many points each dot stands for: one, or a handful when they do not fit one a dot. */
	count: number;
	/** How dots are drawn by their sizes, when they are: the scale the key reads. */
	sizing: Sizing | undefined;
	/** Whether there is a row to draw and room across for its dots. */
	roomy: boolean;
	/** The top of the line of words under the axis's numbers, and the middle of the line under it. */
	footY: number;
	moreY: number;
};

/** Each swarm's rows, by the words for points in no group (`once`): none of it hangs on the size. */
const ROWS: Kept<readonly Placed[], SwarmRow[]> = new WeakMap();

/** The room under the rows: the axis's numbers, then a line of small words. */
const BELOW = X_ROOM + LINE.tick;

/** How many rows are drawn and the height they share: all, else the first that fit at their least and a line for the rest. */
function rowsIn(count: number, room: number): { shown: number; height: number; more: boolean } {
	if (count * LEAST_ROW <= room) return { shown: count, height: room, more: false };
	const left = room - MORE_ROOM;
	return { shown: Math.max(0, Math.floor(left / LEAST_ROW)), height: left, more: true };
}

/**
 * The rows' frame, from where each row was set: its names, each row's middle and box, and how
 * many fit. Built here and not by the shared `rowFrame`, which sets rows of one height: a
 * swarm's rows share the height by what each pile needs, so each row's middle and box are its
 * own band's, and `rowHeight` is only their average, for the line that counts rows left out.
 */
function frameOf(
	bands: readonly Band[],
	at: { left: number; names: number; top: number; fit: number; env: Env },
): RowFrame {
	const { env } = at;
	const middle = (slot: number) => {
		const pile = bands[slot]?.pile;
		return pile === undefined ? at.top : pile.y + pile.height / 2;
	};
	const bottom = bands.at(-1)?.box;
	return {
		names: at.names,
		left: at.left,
		top: at.top,
		rowHeight: bottom === undefined ? 0 : (bottom.y + bottom.height - at.top) / bands.length,
		fit: at.fit,
		shown: bands.length,
		// A swarm fills any height it is given, and asks for none.
		natural: env.height,
		middle,
		band: (slot) => bands[slot]?.box ?? { x: 0, y: at.top, width: env.width, height: 0 },
	};
}

/** The value axis and where values sit across: inside the names and the numbers' halves at the ends. */
function across(values: readonly number[], at: { rule: SwarmRule; left: number; env: Env }) {
	const { env, rule } = at;
	const inset = widestReach(widestRadius(rule.size !== undefined));
	const axis = valueAxis(values, {
		zero: "near",
		count: ticksAcross(env.width - at.left - 2 * inset),
		reads: rule.measure,
	});
	const tick = tickTexts(axis, rule.measure);
	const half = (value: number | undefined) =>
		value === undefined ? 0 : env.measure(tick(value), TEXT.tick) / 2;
	const from = Math.max(at.left + inset, half(axis.ticks[0]));
	const to = Math.min(env.width - inset, env.width - half(axis.ticks.at(-1)) - 1);
	return { axis, x: placeOn(axis, from, to), from, to, inset };
}

/**
 * Where the rows lie down, from the top of the plot: the height they share, and a lane over each
 * row for the median's words when every row's can be written across, else none.
 */
function roomOf(
	kept: readonly SwarmRow[],
	at: {
		rule: SwarmRule;
		axis: ValueAxis;
		x: Place;
		plot: Box;
		median: string;
		env: Env;
		height: number;
	},
) {
	const writable = mediansWritable(
		{ kept, axis: at.axis, x: at.x, measure: at.rule.measure, label: at.median },
		{ plot: at.plot, measure: at.env.measure },
	);
	return {
		top: at.plot.y,
		height: at.height,
		lane: writable && at.rule.lanes !== false ? LANE : 0,
	};
}

/** Where a swarm's rows, axis and dots go, with lanes over the rows or none, as the rule says. */
function laidOut(
	all: readonly Placed[],
	rule: SwarmRule,
	at: { ungrouped: string; median: string; env: Env },
): SwarmLayout {
	const { env } = at;
	const named = grouped(all);
	const rows = once(ROWS, all, [at.ungrouped], () => rowsOf(all, at.ungrouped));
	const box = contentBox(env, rule);
	const fit = rowsIn(rows.length, box.height - BELOW);
	const kept = rows.slice(0, fit.shown);
	const names = named
		? namesWidth(
				kept.map((r) => r.label),
				env,
			)
		: 0;
	const left = named ? names + SPACE.names : 0;
	const values = kept.flatMap((row) => row.points.map((p) => p.value));
	const { axis, x, from, to, inset } = across(values, { rule, left, env });
	const width = Math.max(1, to - from + 2 * inset);
	const roomy = to - from >= LEAST_PLOT && kept.length > 0;
	const plot = { x: from - inset, y: box.y, width, height: 1 };
	const room = roomOf(kept, { rule, axis, x, plot, median: at.median, env, height: fit.height });
	const shared = { ...room, between: rows.length > 1 ? BETWEEN : 0 };
	const placed = roomy
		? dotsOf(
				{ kept, x, room: shared, width, focus: rule.focus, ends: rule.ends },
				rule.size !== undefined,
			)
		: { dots: [], bands: [], count: 1, sizing: undefined, lane: 0 };
	const bands = placed.bands.map((band) => ({
		box: { ...band.box, x: plot.x, width },
		pile: { ...band.pile, x: plot.x, width },
	}));
	const frame = frameOf(bands, {
		left,
		names,
		top: box.y,
		fit: fit.shown + (fit.more ? 1 : 0),
		env,
	});
	const bottom = box.y + (roomy ? fit.height : 0);
	return {
		frame,
		grouped: named,
		rows,
		kept,
		axis,
		x,
		plot: { ...plot, height: Math.max(1, bottom - box.y) },
		piles: bands.map((band) => band.pile),
		bands: bands.map((band) => band.box),
		lane: placed.lane,
		dots: placed.dots,
		count: placed.count,
		sizing: placed.sizing,
		roomy,
		footY: bottom + X_ROOM + 1,
		moreY: bottom + BELOW + MORE_ROOM / 2,
	};
}

/**
 * Where a swarm's rows, axis and dots go. Its rows keep a lane for the median's words when every
 * row's can be written across; when, with the dots piled, no name finds a place clear of them,
 * the lanes are given up and the rows take their room, so no lane is kept for no words.
 */
export function layoutOf(
	all: readonly Placed[],
	rule: SwarmRule,
	at: { ungrouped: string; median: string; env: Env },
): SwarmLayout {
	const layout = laidOut(all, rule, at);
	if (layout.lane === 0) return layout;
	const words = { swarm: { median: at.median } };
	const notes = medianNotes({ layout, env: at.env, measure: rule.measure, words });
	return notes.lines.length > 0 && notes.names.length === 0
		? laidOut(all, { ...rule, lanes: false }, at)
		: layout;
}
