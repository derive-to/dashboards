import { keyOf } from "../data/rows";
import type { Env, Measure } from "../data/types";
import { tintOf } from "../marks/shade";
import { pathRound } from "../scene/markup";
import type { Box, Paint, Part, SceneNode } from "../scene/types";
import { fitOrNone, fitted, keepsLetters, wholeOf } from "../text/measure";
import { INK, LINE, MARK, MUTED, RULE, SPACE, SURFACE, TEXT } from "../theme";
import type { GridOptions } from "./grid";
import type { GridData } from "./grid-data";
import { CELL_TEXT, type Cell, type GridLayout, SIZE_ROOM } from "./grid-layout";
import { rowName } from "./row-chart";

// A grid's marks: the words over it, each row's name and size, and its cells, each shaded by
// its value and saying its number when the number fits.

/** How far over the cells the middle of their columns' names sits: half a line of them. */
const OVER = LINE.tick / 2;

type Word = { text: string; x: number; y?: number; anchor: "start" | "middle" | "end" };

/**
 * Every column's name cut to its own column, for columns that are categories: a plan cannot be
 * inferred from its neighbours as a date can. Nothing where a column has no room for the first
 * letters of its name, or where two cut names would read alike, since a name that reads as
 * another names neither.
 */
function cutNames(names: readonly string[], room: number, env: Env): string[] | undefined {
	const reads = (cut: string, name: string) => cut === name || keepsLetters(cut);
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
 * The cells with no value. Where the cells' numbers are written, an empty cell is the bare
 * surface with a muted dash where its number would be: an outlined box among numbers reads as a
 * field to fill in. Where they are not, it is an outline in the hairline's colour: the palest
 * shade is close to the surface, so an empty cell is never left to be told from a low value by
 * its shade alone, and the hairline's colour, not the words', keeps a column of empty cells
 * from outshining the outline of the best cell.
 */
export const emptyNodes = (layout: GridLayout): SceneNode[] =>
	layout.empty.flatMap(({ key, box }): SceneNode[] =>
		layout.write === undefined
			? [
					{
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
					},
				]
			: [
					{
						kind: "text",
						part: "grid",
						key,
						x: box.x + box.width / 2,
						y: box.y + box.height / 2,
						text: "–",
						...CELL_TEXT,
						fill: MUTED,
						anchor: "middle",
						baseline: "middle",
					},
				],
	);

/** A cell's colour: the grid's one hue, whatever its value. What its stop's swatch wears too. */
export const colorOf = (
	cell: Pick<Cell, "value">,
	at: Pick<GridAt, "own" | "negative" | "mixed">,
): Paint => (at.mixed && cell.value < 0 ? at.negative : at.own);

/**
 * How a cell holding a value is filled: its colour, as strong as its value is high, the highest
 * the colour itself. Its number turns white where the shade is deep enough for white to read
 * better, so no cell stops short of its colour to keep a dark number readable. The legend's
 * steps are filled by this too.
 */
export const fillOf = (cell: Pick<Cell, "value">, at: GridAt) => ({
	fill: tintOf(colorOf(cell, at), at.shade(cell.value)),
});

/**
 * A cell: its shade, and its number when the cells' numbers are written, white or dark by the
 * shade. They are written in every cell or in none, so a cell with no number is never taken for
 * a cell with no value.
 */
export function cellNodes(cell: Cell, at: GridAt): SceneNode[] {
	const { box } = cell;
	const { write } = at.layout;
	const { fill } = fillOf(cell, at);
	return [
		{
			kind: "rect",
			part: "cell",
			key: cell.key,
			...box,
			radius: at.layout.radius,
			fill,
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
						on: fill,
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
 * The outline of the one cell that holds the best value (`bestOf`), in ink with a hair of the
 * surface inside it, just inside the cell's own edge (`outlineIn`): the cell a reader looks for is found
 * without reading every number. It is no mark of the cell's own, so it has no key: a pointer
 * finds the cell, not its outline. Nothing when no one cell is best, or it is not among the
 * rows drawn, or the legend has no room to say what the outline means: an outline nothing
 * explains reads as a selection, or as one more empty cell.
 */
export function bestNodes(at: GridAt): SceneNode[] {
	const { best, radius, legend } = at.layout;
	if (best === undefined || legend?.best === undefined) return [];
	return outlineIn(best.box, radius);
}

/** How thick the hair of the surface inside an outline is. */
const OUTLINE_HAIR = 1;

/**
 * An outline just inside a box's edge, so it never runs past the picture: ink, and inside it a
 * hair of the surface, so it reads on a cell of any shade (the ink on a pale one, the surface's
 * hair on one as deep as its colour), as the ring that lights a mark does.
 */
export function outlineIn(box: Box, radius: number): SceneNode[] {
	const ring = (by: number, width: number, stroke: Paint, part: Part): SceneNode => {
		const inset = by + width / 2;
		const inner = {
			x: box.x + inset,
			y: box.y + inset,
			width: Math.max(0, box.width - 2 * inset),
			height: Math.max(0, box.height - 2 * inset),
		};
		const d = roundedPath(inner, Math.max(0, radius - inset));
		return { kind: "path", part, d, stroke, strokeWidth: width };
	};
	return [ring(0, OUTLINE, INK, "best"), ring(OUTLINE, OUTLINE_HAIR, SURFACE, "best-hair")];
}
