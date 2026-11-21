import { keyOf, type Named, pairKey } from "../data/rows";
import type { Env, Measure } from "../data/types";
import { shapesFor } from "../marks/budget";
import type { Box } from "../scene/types";
import { widest } from "../text/measure";
import { LINE, MARK, SPACE, TEXT } from "../theme";
import type { GridOptions } from "./grid";
import { colorsOf, type GridData } from "./grid-data";
import { namesWidth, type RowFrame, rowFrame, rowPlot } from "./row-chart";

// Where a grid's parts go: the rows' names in the shared row frame, the sizes beside them, the
// cells in what is left, and how much of the legend under them fits.

/** The room the column names take over the cells: a line of them, and the grid's own gap under it. */
const HEAD = LINE.tick + 6;
/** The room beside a row's size. */
export const SIZE_ROOM = 14;
/** A row is this tall at most. */
const TALLEST = 30;
/** The legend's ramp: how wide and how tall it is, and how many steps of shade it is made of. */
export const RAMP = { width: 96, height: 6, steps: 5 };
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
};

/** The rows' frame, the room the sizes take, the plot (the box the cells fill) and one cell's width. */
export type GridLayout = {
	frame: RowFrame;
	sizes: number;
	plot: Box;
	step: number;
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
	/** Whether the cells' numbers are written: all of them, or none when one has no room. */
	numbers: boolean;
	/** Whether they are written in full, where short two values would read alike (`numbersOf`). */
	full: boolean;
	/** The legend under the rows, when there is one. */
	legend: LegendFit | undefined;
};

/** The room a cell keeps around its number, across and down. */
const INSET = { across: 6, down: 4 };

/** Whether a number as written fits inside a cell. */
const fits = (cell: Cell, text: string, env: Env) =>
	env.measure(text, TEXT.value) <= cell.box.width - INSET.across &&
	cell.box.height >= TEXT.value.size + INSET.down;

/**
 * How the cells' numbers are written, in every cell alike: not at all when one has no room,
 * since a cell with no number would be taken for a cell with no value; short, as an axis tick
 * is; or in full, where short two different values would read alike ($1,000,001 and $1,000,400
 * are both "$1M") and every cell has the room. Each cell's short number is written once.
 */
function numbersOf(filled: readonly Cell[], measure: Measure, env: Env) {
	const short = filled.map((cell) => measure.tick(cell.value));
	if (!filled.every((cell, i) => fits(cell, short[i] ?? "", env)))
		return { numbers: false, full: false };
	const alike = new Set(short).size < new Set(filled.map((cell) => cell.value)).size;
	const full = alike && filled.every((cell) => fits(cell, measure.text(cell.value), env));
	return { numbers: true, full };
}

/** No more rows than the picture's mark budget has cells for, since a row draws a cell a column. */
const capOf = (data: GridData, env: Env) =>
	Math.max(1, Math.floor(shapesFor(env.width) / Math.max(1, data.columns.length)));

/** The room the sizes take beside the row names, with the gap after them: none without sizes. */
function sizesOf(options: GridOptions, env: Env): number {
	const sized = options.sizes === undefined ? [] : [...options.sizes, options.sizeTitle ?? ""];
	return sized.length === 0 ? 0 : Math.ceil(widest(sized, TEXT.name, env.measure)) + SIZE_ROOM;
}

/**
 * The range's two ends as a legend writes them: short, as an axis tick is, or in full where
 * short they read alike (1,001 and 1,004 are both "1K"). None when they are one value, or read
 * alike even in full: a ramp between two of the same number says nothing.
 */
function endsWritten(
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
function legendFit(
	options: GridOptions,
	data: GridData,
	env: Env,
	ends = colorsOf(data, options.range, options.diverging).ends,
): LegendFit | undefined {
	const { label } = options.measure;
	const words = endsWritten(ends, options.measure);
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
	return { ends, words, named, edge: needs > beside };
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
	most: TALLEST,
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
	const placed = {
		frame,
		sizes,
		step: width / Math.max(1, data.columns.length),
		plot: rowPlot(frame, across, frame.shown),
	};
	const filled = cellsOf(data, placed);
	return {
		...placed,
		kept: data.rows.slice(0, frame.shown),
		across,
		filled,
		empty: emptyOf(data, placed),
		drawn: data.values.some((row) => row.some((value) => value !== null)),
		...numbersOf(filled, options.measure, env),
		legend,
	};
}

/** A place in the grid: which row and column it is, what the data calls it, and its box. */
export type Spot = { row: number; column: number; key: string; box: Box };

/** A cell with a value: its place, and the value there. */
export type Cell = Spot & { value: number };

/** The box of the cell at a row and a column of those drawn. */
const boxAt = (
	at: { row: number; column: number },
	layout: Pick<GridLayout, "frame" | "plot" | "step">,
): Box => ({
	x: layout.plot.x + at.column * layout.step,
	y: layout.plot.y + at.row * layout.frame.rowHeight,
	// The hair between cells is given up before a cell is: a cell is never less than nothing.
	width: Math.max(MARK.least, layout.step - MARK.hair),
	height: Math.max(MARK.least, layout.frame.rowHeight - MARK.hair),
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
function cellsOf(data: GridData, layout: Pick<GridLayout, "frame" | "plot" | "step">): Cell[] {
	return placesOf(data, layout.frame.shown).flatMap((place): Cell[] =>
		place.value === null ? [] : [{ ...place, value: place.value, box: boxAt(place, layout) }],
	);
}

/** Every place of the rows drawn that has no value, with its box. */
const emptyOf = (data: GridData, layout: Pick<GridLayout, "frame" | "plot" | "step">): Spot[] =>
	placesOf(data, layout.frame.shown).flatMap(({ value, ...place }): Spot[] =>
		value === null ? [{ ...place, box: boxAt(place, layout) }] : [],
	);
