import type { Env, Header } from "../data/types";
import { aroundHeight, bare, contentBox, LEAST_PLOT } from "../layout/frame";
import type { Box, Scene } from "../scene/types";
import { widest } from "../text/measure";
import { SPACE, TEXT } from "../theme";

export { leftOf, leftOut } from "../marks/more";
export {
	rowBar,
	rowName,
	rowStop,
	rowsMore,
	rowsZero,
	rowValue,
} from "./row-marks";

// Every chart of rows lying down (ranked bars, a dumbbell, a funnel, a waterfall, and the rows
// of a grid) is laid out the same way: a column of names at the left, cut to a share of the
// width; the marks to its right, with room past their ends for their numbers; rows of one
// height, as many as fit; and, when they do not all fit, a line that says how many are left
// out. A kind says what a row draws; this does the rest. The frame is here; the marks every
// row chart shares are in `row-marks.ts`, and reached through this file.

/** A row is this tall at most and at least; a bar this thick at most, with this much between two. */
export const ROW = { most: 34, least: 20, thick: 18, between: 8 };
/** The most of the width the names take, and the least the marks keep whatever the numbers ask. */
const NAMES = 0.38;
const LEAST_MARKS = 40;
/** The least the marks keep in a chart too narrow for names: numbers come before long bars. */
export const LEAST_BARE_MARKS = 24;

export type RowFrame = {
	/** The width the names take, and where the marks may start. */
	names: number;
	left: number;
	top: number;
	rowHeight: number;
	/** How many rows fit, and how many are drawn: all, else one less, the last line counting the rest. */
	fit: number;
	shown: number;
	/**
	 * The picture's height with every row at its fullest and none left out, whatever height the
	 * picture was given: what the chart asks for (`Scene.natural`).
	 */
	natural: number;
	/** The height that draws every row, the same at any height; none when the kind caps the rows. */
	wants?: number;
	/** The middle of the row in a slot, and the box of the whole row there. */
	middle: (slot: number) => number;
	band: (slot: number) => Box;
};

/** What a kind keeps for itself above and below the rows, and how tall it lets a row grow. */
export type RowRule = {
	header: Header;
	above?: number;
	below?: number;
	most?: number;
	/** Other words the names' column holds: a title over it. */
	also?: readonly string[];
	/** The most rows that may be drawn, whatever room there is: what a kind's marks allow. */
	cap?: number;
	/**
	 * The labels of the rows drawn, given how many are: the first, unless the kind keeps others
	 * (a row in focus, a closing total). The names' column is as wide as these need, not as wide
	 * as a row with no room would have.
	 */
	labelsOf?: (shown: number) => readonly string[];
};

/**
 * The height some rows ask for under a kind's rule: the header and the source, what the kind
 * keeps above and below, and every row at its fullest, as many as the kind's marks allow
 * (`cap`). It turns on how many rows there are, never on the height given.
 */
const naturalOf = (rule: RowRule, count: number) =>
	aroundHeight(rule.header) +
	(rule.above ?? 0) +
	Math.min(count, rule.cap ?? Number.POSITIVE_INFINITY) * (rule.most ?? ROW.most) +
	(rule.below ?? 0);

/**
 * A chart of rows asked only how tall it would be (`Env.sizing`): its header alone, with the
 * height its rows ask for when it has a value to draw. No row is laid out and nothing is said
 * of them: this scene sizes a box, and is not one to read or to show.
 */
export function sizingOf(env: Env, rule: RowRule, rows: { count: number; drawn: boolean }): Scene {
	const scene = bare(env, rule.header, "");
	if (!rows.drawn || rows.count === 0) return scene;
	return { ...scene, natural: naturalOf(rule, rows.count) };
}

/** How wide the names' column is for some words: as wide as the widest, never past its share of the width. */
export const namesWidth = (words: readonly string[], env: Env) =>
	Math.min(env.width * NAMES, Math.ceil(widest(words, TEXT.name, env.measure)));

/**
 * The height that draws every row, whatever the height now: the same at every height, so a box
 * that grows to it draws them all and stays. None when the kind's cap leaves rows out.
 */
const wantsFor = (count: number, at: { room: number; cap: number; env: Env }) =>
	count <= at.cap ? { wants: Math.ceil(at.env.height - at.room + count * ROW.least) } : {};

/** Where the rows named by some labels go. */
export function rowFrame(labels: readonly string[], rule: RowRule, env: Env): RowFrame {
	const box = contentBox(env, rule.header);
	const above = rule.above ?? 0;
	const below = rule.below ?? 0;
	const top = box.y + above;
	const room = Math.max(0, box.height - above - below);
	const tallest = rule.most ?? ROW.most;
	const rowHeight = Math.max(ROW.least, Math.min(tallest, room / Math.max(1, labels.length)));
	const cap = rule.cap ?? Number.POSITIVE_INFINITY;
	const fit = Math.min(Math.floor(room / rowHeight), cap);
	// How many rows fit does not depend on their names, so the names measured are the drawn ones'.
	const shown = labels.length <= fit ? labels.length : Math.max(0, fit - 1);
	const names = namesWidth(
		[...(rule.labelsOf?.(shown) ?? labels.slice(0, shown)), ...(rule.also ?? [])],
		env,
	);
	return {
		names,
		left: names + SPACE.names,
		top,
		rowHeight,
		fit,
		shown,
		natural: naturalOf(rule, labels.length),
		...wantsFor(labels.length, { room, cap, env }),
		middle: (slot) => top + (slot + 0.5) * rowHeight,
		band: (slot) => ({ x: 0, y: top + slot * rowHeight, width: env.width, height: rowHeight }),
	};
}

/** How thick a row's bar is: the row less the room between two bars, never more than a bar's most. */
export const barThick = (rowHeight: number, between: number = ROW.between) =>
	Math.max(1, Math.min(ROW.thick, rowHeight - between));

/** Where the marks run from and to, and whether the numbers got all the room they asked for. */
export type Reach = { from: number; to: number; fits: boolean };

/**
 * Where the marks run: from the names to the right edge, less the room kept past their ends for
 * the numbers written there, on the left too when a mark can run left of zero. The numbers
 * never squeeze the marks under a least width (`least`, 40 pixels unless a kind asks for less):
 * numbers with no room are left out, and the marks run the whole stretch.
 */
export function reachOf(
	frame: RowFrame,
	texts: readonly string[],
	at: { env: Env; bothSides?: boolean; least?: number },
): Reach {
	const sides = at.bothSides === true ? 2 : 1;
	// A number sits `SPACE.value` past its mark; a pixel more keeps it off the picture's edge.
	const pad = SPACE.value + 1;
	const cap = (at.env.width - frame.left - pad * sides - (at.least ?? LEAST_MARKS)) / sides;
	const wanted = Math.ceil(widest(texts, TEXT.value, at.env.measure));
	// Numbers that have no room are not written, and keep none: the marks take it back.
	const fits = wanted <= cap;
	const room = fits ? Math.max(0, wanted) : 0;
	const from = frame.left + (sides === 2 ? room + pad : 0);
	return { from, to: Math.max(from + 1, at.env.width - room - pad), fits };
}

/** The plot of a row chart: between the marks' ends, as tall as the slots drawn. */
export const rowPlot = (
	frame: RowFrame,
	reach: { from: number; to: number },
	slots: number,
): Box => ({
	x: reach.from,
	y: frame.top,
	width: reach.to - reach.from,
	height: Math.max(1, slots * frame.rowHeight),
});

/**
 * Which rows are drawn when not all fit: the first that fit, except that a row the chart is
 * about (one in focus) is never the one left out while another could be. In the rows' order.
 */
export function keptRows<T>(rows: readonly T[], shown: number, matters: (row: T) => boolean): T[] {
	if (rows.length <= shown) return [...rows];
	const must = new Set(rows.filter((row) => matters(row)).slice(0, shown));
	const rest = new Set(rows.filter((row) => !must.has(row)).slice(0, shown - must.size));
	return rows.filter((row) => must.has(row) || rest.has(row));
}

/** A row drawn, and the slot it is drawn in, top to bottom. */
export type Slotted<T> = { row: T; slot: number };

/**
 * The rows drawn, each in its slot, and the slot of the line that counts the rest. When rows
 * are left out, the line stands where the first of them would have been, and a row kept from
 * further down (one the chart is about, a closing total) is drawn under it: the reader sees
 * where the rows were cut, and never takes a row from far down the list for the next in order.
 */
export function slotted<T>(
	rows: readonly T[],
	kept: readonly T[],
): { kept: Slotted<T>[]; moreSlot: number } {
	const cut = rows.findIndex((row) => !kept.includes(row));
	if (cut === -1) return { kept: kept.map((row, slot) => ({ row, slot })), moreSlot: kept.length };
	return { kept: kept.map((row, i) => ({ row, slot: i < cut ? i : i + 1 })), moreSlot: cut };
}

/** How many slots some rows drawn take, the line that counts the rest among them: down to the last row's. */
export const slotsOf = (kept: readonly Slotted<unknown>[]) => (kept.at(-1)?.slot ?? -1) + 1;

/**
 * Whether a row chart has anything to draw and room to draw it: some row has a value, a row
 * fits down, and the marks have room across. Without, the chart is its header alone.
 */
export const hasRoom = (frame: RowFrame, reach: { from: number; to: number }, drawn: boolean) =>
	drawn && frame.shown > 0 && reach.to - reach.from >= LEAST_PLOT;

/** What a row chart's scene says of the height that draws all its rows. */
export const wantsOf = (frame: RowFrame): { wants?: number } =>
	frame.wants === undefined ? {} : { wants: frame.wants };
