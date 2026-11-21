import { keyOf, type Named, pairKey } from "../data/rows";
import type { Env, Measure } from "../data/types";
import { shapesFor } from "../marks/budget";
import type { Box } from "../scene/types";
import { widest } from "../text/measure";
import { LINE, MARK, TEXT } from "../theme";
import type { GridOptions } from "./grid";
import { cellText, type GridData } from "./grid-data";
import { type RowFrame, rowFrame, rowPlot } from "./row-chart";

// Where a grid's parts go: the rows' names in the shared row frame, the sizes beside them, and
// the cells in what is left.

/** The room the column names take over the cells: a line of them, and the grid's own gap under it. */
const HEAD = LINE.tick + 6;
/** The room beside a row's size. */
export const SIZE_ROOM = 14;
/** A row is this tall at most. */
const TALLEST = 30;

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
	/**
	 * How the cells' numbers are written: in full, as the table writes them, where every one has
	 * room; else short (the measure's tick, "1B"); none when one has no room even so.
	 */
	write: ((cell: Cell) => string) | undefined;
};

/** The room a cell keeps around its number, across and down. */
const INSET = { across: 6, down: 4 };

/** Whether a cell's number, so written, fits inside it. */
const fits = (text: string, cell: Cell, env: Env) =>
	env.measure(text, TEXT.value) <= cell.box.width - INSET.across &&
	cell.box.height >= TEXT.value.size + INSET.down;

/** How the cells' numbers are written: the first way every one of them fits. */
function writing(filled: readonly Cell[], data: GridData, measure: Measure, env: Env) {
	const full = (cell: Cell) => cellText(data, measure, cell);
	const short = (cell: Cell) => measure.tick(cell.value);
	return [full, short].find((write) => filled.every((cell) => fits(write(cell), cell, env)));
}

/** Where the rows, the sizes and the cells go. */
export function layoutOf(data: GridData, options: GridOptions, env: Env): GridLayout {
	const frame = rowFrame(
		data.rows.map((row) => row.label),
		{
			header: options,
			above: HEAD,
			most: TALLEST,
			// A row draws a cell a column: no more rows than the picture's mark budget has cells for.
			cap: Math.max(1, Math.floor(shapesFor(env.width) / Math.max(1, data.columns.length))),
			...(options.rowTitle === undefined ? {} : { also: [options.rowTitle] }),
		},
		env,
	);
	const sized = options.sizes === undefined ? [] : [...options.sizes, options.sizeTitle ?? ""];
	const sizes =
		sized.length === 0 ? 0 : Math.ceil(widest(sized, TEXT.name, env.measure)) + SIZE_ROOM;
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
		write: writing(filled, data, options.measure, env),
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
