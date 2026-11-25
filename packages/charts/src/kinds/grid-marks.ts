import { keyOf } from "../data/rows";
import type { Env, Measure } from "../data/types";
import { pathRound } from "../scene/markup";
import type { Box, Paint, SceneNode } from "../scene/types";
import { fitOrNone, fitted, wholeOf } from "../text/measure";
import { INK, LINE, MARK, RULE, SPACE, SURFACE, TEXT } from "../theme";
import type { GridOptions } from "./grid";
import type { GridData } from "./grid-data";
import { type Cell, type GridLayout, SIZE_ROOM } from "./grid-layout";
import { rowName } from "./row-chart";

// A grid's marks: the words over it, each row's name and size, and its cells, each shaded by
// its value and saying its number when the number fits.

/** How far over the cells the middle of their columns' names sits: half a line of them. */
const OVER = LINE.tick / 2;

type Word = { text: string; x: number; y?: number; anchor: "start" | "middle" | "end" };

/** The fewest letters a cut name keeps before its ellipsis: fewer name nothing. */
const LEAST_LETTERS = 3;

/**
 * Every column's name cut to its own column, for columns that are categories: a plan cannot be
 * inferred from its neighbours as a date can. Nothing where a column has no room for the first
 * letters of its name, or where two cut names would read alike, since a name that reads as
 * another names neither.
 */
function cutNames(names: readonly string[], room: number, env: Env): string[] | undefined {
	const reads = (cut: string, name: string) =>
		cut === name || cut.slice(0, cut.indexOf("…")).length >= LEAST_LETTERS;
	const cuts = names.flatMap((name) => {
		const cut = fitOrNone(name, { width: room, font: TEXT.tick, measure: env.measure });
		return cut !== undefined && reads(cut, name) ? [cut] : [];
	});
	const all = cuts.length === names.length && new Set(cuts).size === cuts.length;
	return all ? cuts : undefined;
}

/**
 * The columns' names over the cells: every one when they fit side by side; for categories,
 * every one cut to its column while each still reads (`cutNames`); else the first at the left
 * and the last at the right, each cut to its half, so no two ever touch.
 */
function columnNames(
	data: GridData,
	layout: GridLayout,
	at: { env: Env; categories: boolean },
): Word[] {
	const { plot, step } = layout;
	const { env } = at;
	const wide = (text: string) => env.measure(text, TEXT.tick);
	const names = data.columns.map((column) => column.label);
	const room = step - MARK.hair;
	const fits = names.every((name) => wide(name) <= room);
	const each = fits ? names : at.categories ? cutNames(names, room, env) : undefined;
	if (each !== undefined)
		return each.map((text, i) => ({
			text,
			...wholeOf(text, names[i] ?? text),
			x: plot.x + (i + 0.5) * step,
			anchor: "middle",
		}));
	const half = (plot.width - SPACE.ticks) / 2;
	const cut = (text: string | undefined) =>
		text === undefined
			? undefined
			: fitOrNone(text, { width: half, font: TEXT.tick, measure: env.measure });
	const first = cut(names[0]);
	const last = cut(names.length > 1 ? names.at(-1) : undefined);
	return [
		...(first === undefined
			? []
			: [
					{
						text: first,
						...wholeOf(first, names[0] ?? first),
						x: plot.x,
						anchor: "start" as const,
					},
				]),
		...(last === undefined
			? []
			: [
					{
						text: last,
						...wholeOf(last, names.at(-1) ?? last),
						x: plot.x + plot.width,
						anchor: "end" as const,
					},
				]),
	];
}

/** A name that is a figure: digits with their separators, a sign before them, a percent after. */
const FIGURE = /^[-−+]?\d[\d.,\s]*%?$/u;

/**
 * Which side of their column the rows' names and the title over them are set from. Names are
 * words, set from the left. Rows named by figures (months after an offer, a discount's size)
 * are a column of numbers, set from its end as a table sets one: the title over them is as
 * wide as its words, and from the left a row's "7" stood a title's width away from its cells.
 */
function namesSide(layout: Pick<GridLayout, "frame" | "kept">) {
	const figures =
		layout.kept.length > 0 && layout.kept.every((row) => FIGURE.test(row.label.trim()));
	return figures
		? { x: layout.frame.names, anchor: "end" as const }
		: { x: 0, anchor: "start" as const };
}

/**
 * The words over the grid: the title over the names, the one over the sizes, the columns' names,
 * and the word over those on a line of its own, from the first cell's left edge.
 */
export function heads(data: GridData, options: GridOptions, at: GridAt): SceneNode[] {
	const { layout, env } = at;
	const { names } = layout.frame;
	const { plot } = layout;
	const fit = (text: string, room: number) => fitted(text, room, TEXT.tick, env.measure);
	const titles: Word[] = [
		...(options.columnTitle === undefined
			? []
			: [
					{
						...fit(options.columnTitle, plot.width),
						x: plot.x,
						y: plot.y - OVER - LINE.tick,
						anchor: "start" as const,
					},
				]),
		...(options.rowTitle === undefined
			? []
			: [{ ...fit(options.rowTitle, names), ...namesSide(layout) }]),
		...(options.sizeTitle === undefined
			? []
			: [
					{
						...fit(options.sizeTitle, layout.sizes - SIZE_ROOM),
						x: names + layout.sizes,
						anchor: "end" as const,
					},
				]),
	];
	// Columns over time are dates, which their neighbours imply; any others are categories.
	const categories = options.time === undefined;
	return [...titles, ...columnNames(data, layout, { env, categories })]
		.filter((word) => word.text !== "")
		.map((word) => ({
			kind: "text",
			part: "column",
			y: plot.y - OVER,
			...TEXT.tick,
			...word,
		}));
}

/** What a grid's marks are drawn with: where things go, how a value reads, its shade and colour. */
export type GridAt = {
	layout: GridLayout;
	measure: Measure;
	/** How dark a value's cell is, from 0 to 1. */
	shade: (value: number) => number;
	/** The chart's own colour: the one hue every cell is a shade of. */
	own: Paint;
	/** How strong the hue is in the deepest cell with its number on it: as deep as the ink still reads on this colour. */
	deepest: number;
	negative: Paint;
	mixed: boolean;
	env: Env;
};

/** Each row's name on its side of the names' column, and its size beside it. */
export function sides(options: GridOptions, at: GridAt): SceneNode[] {
	const { frame, kept } = at.layout;
	const side = namesSide(at.layout);
	return [
		...kept.map(
			(row, slot): SceneNode => ({
				...rowName(row.label, { frame, slot, env: at.env, key: keyOf(row) }),
				...side,
			}),
		),
		...(options.sizes ?? []).slice(0, kept.length).map(
			(text, slot): SceneNode => ({
				kind: "text",
				part: "size",
				x: frame.names + at.layout.sizes,
				y: frame.middle(slot),
				text,
				...TEXT.tick,
				anchor: "end",
				baseline: "middle",
			}),
		),
	];
}

/**
 * The cells with no value: each an outline in the hairline's colour on the bare surface. The
 * palest shade is close to the surface, so an empty cell is drawn as empty, and never left to
 * be told from a low value by its shade alone. The hairline's colour, not the words': a grid
 * with a column of empty cells drew thirty dark boxes, each as strong as the outline of the
 * best cell, and the one mark that says "look here" was lost among them.
 */
export const emptyNodes = (layout: GridLayout): SceneNode[] =>
	layout.empty.map(({ key, box }) => ({
		kind: "rect",
		part: "grid",
		key,
		x: box.x + MARK.hair / 2,
		y: box.y + MARK.hair / 2,
		width: Math.max(0, box.width - MARK.hair),
		height: Math.max(0, box.height - MARK.hair),
		radius: layout.radius,
		fill: SURFACE,
		stroke: RULE,
		strokeWidth: MARK.hair,
	}));

/** A cell's colour: the grid's one hue, whatever its value. What its stop's swatch wears too. */
export const colorOf = (
	cell: Pick<Cell, "value">,
	at: Pick<GridAt, "own" | "negative" | "mixed">,
): Paint => (at.mixed && cell.value < 0 ? at.negative : at.own);

/**
 * How strong a cell's hue is, from the palest to `deepest`, for its shade from 0 to 1: eased
 * (`MARK.heatEase`), so low values lie further apart than high ones. A hue thinly laid over a
 * surface, most of all a dark one, changes least where it is faintest, and a grid's low cells
 * would otherwise read as one.
 */
export const strengthOf = (shade: number, deepest: number) =>
	MARK.palest + (deepest - MARK.palest) * shade ** MARK.heatEase;

/**
 * How a cell holding a value is filled: its colour, as strong as its value is high. A cell with
 * its number on it stops short of the full hue, so the ink reads on every cell in a light and a
 * dark theme, which the palette law holds it to. The legend's steps are filled by this too.
 */
export function fillOf(cell: Pick<Cell, "value">, at: GridAt) {
	const deepest = at.layout.write === undefined ? MARK.deepestBare : at.deepest;
	return { fill: colorOf(cell, at), opacity: strengthOf(at.shade(cell.value), deepest) };
}

/**
 * A cell's number: a value's size and ink at a name's weight. The shade is what a grid is read
 * by; sixty numbers in a value's bold stood heavier than the rows' names beside them.
 */
const CELL_TEXT = { ...TEXT.value, weight: TEXT.name.weight };

/**
 * A cell: its shade, and its number when the cells' numbers are written. They are written in
 * every cell or in none, so a cell with no number is never taken for a cell with no value.
 */
export function cellNodes(cell: Cell, at: GridAt): SceneNode[] {
	const { box } = cell;
	const { write } = at.layout;
	return [
		{
			kind: "rect",
			part: "cell",
			key: cell.key,
			...box,
			radius: at.layout.radius,
			...fillOf(cell, at),
		},
		...(write === undefined
			? []
			: [
					{
						kind: "text" as const,
						part: "value" as const,
						x: box.x + box.width / 2,
						y: box.y + box.height / 2,
						text: write(cell),
						...CELL_TEXT,
						anchor: "middle" as const,
						baseline: "middle" as const,
					},
				]),
	];
}

/** How thick the best cell's outline is. */
export const OUTLINE = 1.5;

/** How far short of a corner a curve's handles stop, as a share of the radius: a quarter of a circle, near enough. */
const HANDLE = 0.4477;

/**
 * A box with rounded corners as a path of lines and curves: an outline has no fill, which a
 * rectangle must have. Every point it names is inside the box.
 */
export function roundedPath(box: Box, radius: number): string {
	const r = Math.max(0, Math.min(radius, box.width / 2, box.height / 2));
	const k = r * HANDLE;
	const [left, top, right, bottom] = [box.x, box.y, box.x + box.width, box.y + box.height];
	const at = (x: number, y: number) => `${pathRound(x)},${pathRound(y)}`;
	return [
		`M${at(left + r, top)}L${at(right - r, top)}`,
		`C${at(right - k, top)} ${at(right, top + k)} ${at(right, top + r)}L${at(right, bottom - r)}`,
		`C${at(right, bottom - k)} ${at(right - k, bottom)} ${at(right - r, bottom)}L${at(left + r, bottom)}`,
		`C${at(left + k, bottom)} ${at(left, bottom - k)} ${at(left, bottom - r)}L${at(left, top + r)}`,
		`C${at(left, top + k)} ${at(left + k, top)} ${at(left + r, top)}Z`,
	].join("");
}

/**
 * The outline of the one cell that holds the best value (`bestOf`), in ink, just inside the
 * cell's own edge so it never runs past the picture: the cell a reader looks for is found
 * without reading every number. It is no mark of the cell's own, so it has no key: a pointer
 * finds the cell, not its outline. Nothing when no one cell is best, or it is not among the
 * rows drawn, or the legend has no room to say what the outline means: an outline nothing
 * explains reads as a selection, or as one more empty cell.
 */
export function bestNodes(at: GridAt): SceneNode[] {
	const { best, radius, legend } = at.layout;
	if (best === undefined || legend?.best === undefined) return [];
	const { box } = best;
	const inset = OUTLINE / 2;
	const within = {
		x: box.x + inset,
		y: box.y + inset,
		width: Math.max(0, box.width - OUTLINE),
		height: Math.max(0, box.height - OUTLINE),
	};
	return [
		{
			kind: "path",
			part: "best",
			d: roundedPath(within, radius - inset),
			stroke: INK,
			strokeWidth: OUTLINE,
		},
	];
}
