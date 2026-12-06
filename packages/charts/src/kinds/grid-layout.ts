import { keyOf, type Named, pairKey } from "../data/rows";
import type { Env, Measure } from "../data/types";
import { wordsOf } from "../data/words";
import { shapesFor } from "../marks/budget";
import { RAMP } from "../marks/shade";
import type { Box } from "../scene/types";
import { widest } from "../text/measure";
import { LINE, MARK, SPACE, TEXT } from "../theme";
import type { GridOptions } from "./grid";
import { cellText, colorsOf, type GridData } from "./grid-data";
import { namesWidth, type RowFrame, rowFrame, rowPlot } from "./row-chart";

// Where a grid's parts go: the rows' names in the shared row frame, the sizes beside them, the
// cells in what is left, and how much of the legend under them fits.

/** The room the column names take over the cells: a line of them, and the grid's own gap under it. */
const HEAD = LINE.tick + 6;
/** The room beside a row's size. */
export const SIZE_ROOM = 14;
/**
 * A row is this tall at most: the rows of a grid share a height, so a grid of few rows draws
 * them as tiles and a grid of many keeps them close.
 */
const TALLEST = { few: 52, many: 30, shared: 208 };

/** The tallest a row may be in a grid of so many rows. */
const tallestFor = (rows: number) =>
	Math.min(TALLEST.few, Math.max(TALLEST.many, TALLEST.shared / Math.max(1, rows)));

/**
 * A cell as large as a tile is set apart from its neighbours by more than a parting: both sides
 * of it are at least `least`. One too small to give up a parting's room (`parts`) is set apart
 * by a hair.
 */
const TILE = { least: 36, gap: 3, parts: 12 };

/**
 * How cells are parted and rounded: apart as tiles where both their sides have the room; else by
 * the parting a treemap's cells and a calendar's days have, which sets each cell apart as a
 * shape of its own (a hair let a grid's cells run together into one coloured table, and its
 * corners cut notches where four cells met); a hair where a side is too small to give that up;
 * and at any size with the corner every mark has.
 */
const partingOf = (rowHeight: number, step: number) => {
	const side = Math.min(rowHeight, step);
	const gap = side >= TILE.least ? TILE.gap : side >= TILE.parts ? MARK.parting : MARK.hair;
	return { gap, radius: MARK.round };
};

/** The outlined square that keys the best cell in the legend, and the room before it. */
/**
 * The key of the outlined cell in a legend: as tall as a line of its words, a grid's as wide as a
 * cell is drawn (a calendar's day is square), with corners small enough that it reads as the
 * cell's outline and not as a ring.
 */
export const BEST_KEY = { size: 9, wide: 14, lead: 14, round: 1.5 };
/** The room the legend takes under the rows: the gap over it, and its line. */
const LEGEND = SPACE.under + LINE.tick;

/**
 * The legend a grid draws: the two ends of the range its shade runs between, and whether the
 * measure's name fits after them.
 */
export type LegendFit = {
	ends: readonly [number, number];
	/** The two ends as the legend writes them: short, or in full where short they read alike. */
	words: readonly [string, string];
	named: boolean;
	/** Whether it starts at the picture's left edge, having no room from the cells' own. */
	edge: boolean;
	/** The word that keys the outlined cell, after the rest, when there is such a cell and the word fits. */
	best: string | undefined;
};

/** The rows' frame, the room the sizes take, the plot (the box the cells fill) and one cell's width. */
export type GridLayout = {
	frame: RowFrame;
	sizes: number;
	plot: Box;
	step: number;
	/** The room between two cells, and how round a cell's corners are. */
	gap: number;
	radius: number;
	/** The one cell that holds the best value, when it is among those drawn (`bestOf`). */
	best: Cell | undefined;
	/** The rows drawn: the first that fit. */
	kept: readonly Named[];
	/** Every cell of the rows drawn that has a value. */
	filled: Cell[];
	/** Every place of the rows drawn that has none. */
	empty: Spot[];
	/** The stretch the cells run across. */
	across: { from: number; to: number };
	/** Whether any cell has a value to draw, in a row drawn or not. */
	drawn: boolean;
	/**
	 * How the cells' numbers are written: in full, as the table writes them, where every one has
	 * room; else short (the measure's tick, "1B"); none when one has no room even so.
	 */
	write: ((cell: Cell) => string) | undefined;
	/** The legend under the rows, when there is one. */
	legend: LegendFit | undefined;
};

/**
 * A cell's number: the small size of a tick at a value's weight. The shade is what a grid is
 * read by, and its numbers are read up close: at a name's size they filled the height of their
 * cells and ran together down a column, and at a name's thin weight they went faint on the
 * deeper shades. Smaller and heavier, each sits in air of its own and holds its shape on any
 * shade.
 */
export const CELL_TEXT = { ...TEXT.value, size: TEXT.tick.size };

/**
 * The room a cell keeps around its number, across and down. Down is measured from the number's
 * size, whose digits stand well inside it: an 11px figure is some 8px tall.
 */
const INSET = { across: 6, down: 3 };

/** Whether a cell's number, so written, fits inside it. */
const fits = (text: string, cell: Cell, env: Env) =>
	env.measure(text, CELL_TEXT) <= cell.box.width - INSET.across &&
	cell.box.height >= CELL_TEXT.size + INSET.down;

/** How the cells' numbers are written: the first way every one of them fits. */
function writing(filled: readonly Cell[], data: GridData, measure: Measure, env: Env) {
	const full = (cell: Cell) => cellText(data, measure, cell);
	const short = (cell: Cell) => measure.tick(cell.value);
	return [full, short].find((write) => filled.every((cell) => fits(write(cell), cell, env)));
}

/** No more rows than the picture's mark budget has cells for, since a row draws a cell a column. */
const capOf = (data: GridData, env: Env) =>
	Math.max(1, Math.floor(shapesFor(env.width) / Math.max(1, data.columns.length)));

/** The room the sizes take beside the row names, with the gap after them: none without sizes. */
function sizesOf(options: GridOptions, env: Env): number {
	const sized = options.sizes === undefined ? [] : [...options.sizes, options.sizeTitle ?? ""];
	return sized.length === 0 ? 0 : Math.ceil(widest(sized, TEXT.name, env.measure)) + SIZE_ROOM;
}

/** The first cell that holds a value, as the grid writes it. */
function writtenAt(data: GridData, measure: Measure, value: number): string | undefined {
	for (const [row, values] of data.values.entries()) {
		const column = values.indexOf(value);
		if (column !== -1) return cellText(data, measure, { row, column, value });
	}
	return undefined;
}

/**
 * The range's two ends as the cells that hold them are written, where two cells do and read
 * apart: a legend from 15.5% to 41.2% under cells that say 15% and 41% named two numbers the
 * grid nowhere shows. None where the range's ends are no cell's (a range that takes zero in).
 */
function endsAsCells(
	data: GridData,
	measure: Measure,
	ends: readonly [number, number],
): readonly [string, string] | undefined {
	const low = writtenAt(data, measure, ends[0]);
	const high = writtenAt(data, measure, ends[1]);
	return low === undefined || high === undefined || low === high ? undefined : [low, high];
}

/**
 * The range's ends as the legend says them: as its cells write them where that is no longer
 * than the legend's own short writing, so a narrow grid's legend still fits; else that writing.
 */
function endsSaid(data: GridData, measure: Measure, ends: readonly [number, number]) {
	const own = endsWritten(ends, measure);
	const cells = endsAsCells(data, measure, ends);
	if (own === undefined || cells === undefined) return own;
	const long = (pair: readonly [string, string]) => pair[0].length + pair[1].length;
	return long(cells) <= long(own) ? cells : own;
}

/**
 * The range's two ends as a legend writes them: short, as an axis tick is, or in full where
 * short they read alike (1,001 and 1,004 are both "1K"). None when they are one value, or read
 * alike even in full: a ramp between two of the same number says nothing.
 */
export function endsWritten(
	ends: readonly [number, number],
	measure: Measure,
): readonly [string, string] | undefined {
	if (!(ends[0] < ends[1])) return undefined;
	const written = [measure.tick, measure.text]
		.map((write): readonly [string, string] => [write(ends[0]), write(ends[1])])
		.find(([low, high]) => low !== high);
	return written;
}

/**
 * How much of the legend the picture has room for: its numbers and ramp, then the measure's
 * name; nothing when even the numbers do not fit its whole width, or the range's ends are one
 * value or read alike even in full (`endsWritten`). It starts under the cells' left edge where
 * that leaves it room, and at the picture's own edge where long row names leave none: a grid
 * whose cells are too small for their numbers is read by its legend alone. The room beside
 * the names is judged with the names of every row the grid has cells for, as at the height it
 * asks for: fewer rows drawn only narrow the names, so the height it asks for does not turn on
 * the height it is given.
 */
export function legendFit(
	options: GridOptions,
	data: GridData,
	env: Env,
	ends = colorsOf(data, options.range, options.diverging).ends,
): LegendFit | undefined {
	const fit = rampFit(options, data, env, ends);
	if (fit === undefined) return undefined;
	const { needs, beside, ...legend } = fit;
	// The best cell is keyed after everything else, where the picture marks it at all.
	const which = options.best === false ? undefined : bestOf(data, options.measure)?.which;
	const word = which === undefined ? undefined : wordsOf(env).best(which);
	const key =
		word === undefined
			? 0
			: BEST_KEY.lead + BEST_KEY.wide + SPACE.value + env.measure(word, TEXT.tick);
	// Under the cells where the rest fits beside the row names, else from the picture's own edge.
	// The key is written only beside the row names, after the rest as placed: it never moves the
	// legend, and a narrower picture, whose legend may have moved to the edge, never shows a key
	// that a wider one left out.
	const edge = needs > beside;
	const best = legend.named && !edge && needs + key <= beside ? word : undefined;
	return { ...legend, best, edge };
}

/** The legend's numbers, ramp and name, and the width they need. */
function rampFit(
	options: GridOptions,
	data: GridData,
	env: Env,
	ends: readonly [number, number],
): (Pick<LegendFit, "ends" | "words" | "named"> & { needs: number; beside: number }) | undefined {
	const { label } = options.measure;
	const words = endsSaid(data, options.measure, ends);
	if (words === undefined) return undefined;
	const [low, high] = words;
	const rows = data.rows.slice(0, capOf(data, env)).map((row) => row.label);
	const names = namesWidth(
		[...rows, ...(options.rowTitle === undefined ? [] : [options.rowTitle])],
		env,
	);
	const beside = env.width - names - SPACE.names - sizesOf(options, env);
	const wide = (text = "") => env.measure(text, TEXT.tick) + SPACE.value;
	const numbers = wide(low) + RAMP.width + wide(high);
	if (numbers > env.width) return undefined;
	// As much as the whole width holds, the name with the numbers where it can; under the
	// cells where that fits beside the row names, else from the picture's own edge.
	const named = numbers + wide(label) <= env.width;
	const needs = named ? numbers + wide(label) : numbers;
	return { ends, words, named, needs, beside };
}

/**
 * The one cell that holds the best value, by the keys of its row and its column: the highest,
 * or the lowest of a measure that is better lower. None when two cells share it (a grid whose
 * every first month is 100% has no one best), and none for a grid of one cell.
 */
function bestOf(
	data: GridData,
	measure: Pick<Measure, "better">,
): { key: string; which: "highest" | "lowest" } | undefined {
	const which = measure.better === "down" ? "lowest" : "highest";
	const sign = which === "lowest" ? -1 : 1;
	const cells = data.rows.flatMap((row, r) =>
		data.columns.flatMap((column, c) => {
			const value = data.values[r]?.[c] ?? null;
			return value === null ? [] : [{ key: pairKey(keyOf(row), keyOf(column)), value }];
		}),
	);
	const top = cells.reduce(
		(most, cell) => Math.max(most, sign * cell.value),
		Number.NEGATIVE_INFINITY,
	);
	const best = cells.filter((cell) => sign * cell.value === top);
	const [only] = best;
	return cells.length < 2 || best.length !== 1 || only === undefined
		? undefined
		: { key: only.key, which };
}

/**
 * A grid's rows: the columns' names over them (and the word over those, when given), a cell no
 * taller than reads as one, the legend under them when it fits, and no more rows than the
 * mark budget has cells for.
 */
export const rowRule = (
	options: GridOptions,
	data: GridData,
	env: Env,
	legend = legendFit(options, data, env),
) => ({
	header: options,
	above: HEAD + (options.columnTitle === undefined ? 0 : LINE.tick),
	below: legend === undefined ? 0 : LEGEND,
	most: tallestFor(data.rows.length),
	cap: capOf(data, env),
});

/**
 * Where the rows, the sizes and the cells go. `ends` are the ends of the range the shade runs
 * between, when the caller has worked them out already: finding them reads every value.
 */
export function layoutOf(
	data: GridData,
	options: GridOptions,
	env: Env,
	ends?: readonly [number, number],
): GridLayout {
	const legend = legendFit(options, data, env, ends);
	const frame = rowFrame(
		data.rows.map((row) => row.label),
		{
			...rowRule(options, data, env, legend),
			...(options.rowTitle === undefined ? {} : { also: [options.rowTitle] }),
		},
		env,
	);
	const sizes = sizesOf(options, env);
	const x = frame.left + sizes;
	const width = Math.max(1, env.width - x);
	const across = { from: x, to: x + width };
	const step = width / Math.max(1, data.columns.length);
	const placed = {
		frame,
		sizes,
		step,
		...partingOf(frame.rowHeight, step),
		plot: rowPlot(frame, across, frame.shown),
	};
	const filled = cellsOf(data, placed);
	const best = options.best === false ? undefined : bestOf(data, options.measure)?.key;
	return {
		...placed,
		best: best === undefined ? undefined : filled.find((cell) => cell.key === best),
		kept: data.rows.slice(0, frame.shown),
		across,
		filled,
		empty: emptyOf(data, placed),
		drawn: data.values.some((row) => row.some((value) => value !== null)),
		write: writing(filled, data, options.measure, env),
		legend,
	};
}

/** A place in the grid: which row and column it is, what the data calls it, and its box. */
export type Spot = { row: number; column: number; key: string; box: Box };

/** A cell with a value: its place, and the value there. */
export type Cell = Spot & { value: number };

/** What places a cell: the rows' frame, the plot, a column's width and the room between cells. */
type Placed = Pick<GridLayout, "frame" | "plot" | "step" | "gap">;

/** The box of the cell at a row and a column of those drawn. */
const boxAt = (at: { row: number; column: number }, layout: Placed): Box => ({
	x: layout.plot.x + at.column * layout.step,
	y: layout.plot.y + at.row * layout.frame.rowHeight,
	// The room between cells is given up before a cell is: a cell is never less than nothing.
	width: Math.max(MARK.least, layout.step - layout.gap),
	height: Math.max(MARK.least, layout.frame.rowHeight - layout.gap),
});

/** Every place of the rows drawn, with the value the data has there, if any. */
const placesOf = (data: GridData, shown: number) =>
	data.rows.slice(0, shown).flatMap((named, row) =>
		data.columns.map((across, column) => ({
			row,
			column,
			key: pairKey(keyOf(named), keyOf(across)),
			value: data.values[row]?.[column] ?? null,
		})),
	);

/** Every cell of the rows drawn that has a value, with its box. */
function cellsOf(data: GridData, layout: Placed): Cell[] {
	return placesOf(data, layout.frame.shown).flatMap((place): Cell[] =>
		place.value === null ? [] : [{ ...place, value: place.value, box: boxAt(place, layout) }],
	);
}

/** Every place of the rows drawn that has no value, with its box. */
const emptyOf = (data: GridData, layout: Placed): Spot[] =>
	placesOf(data, layout.frame.shown).flatMap(({ value, ...place }): Spot[] =>
		value === null ? [{ ...place, box: boxAt(place, layout) }] : [],
	);
