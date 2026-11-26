import { topAsWritten } from "../data/format";
import { keyOf, type Named } from "../data/rows";
import type { Measure } from "../data/types";
import { counted, noValue, shownOf, summary } from "../describe";
import { lazyStop } from "../scene/lazy";
import type { HoverStop } from "../scene/types";
import { cellText, type GridData } from "./grid-data";
import type { Cell, GridLayout, Spot } from "./grid-layout";
import { colorOf, type GridAt } from "./grid-marks";

// What a grid says: the summary for a reader who cannot see it, and what a pointer finds on a cell.

/**
 * What a pointer finds on a place in the grid: its row and column, as the data names them, and
 * its value; with no value there, its name and nothing else, as a row with no value has a stop
 * in every chart of rows, so a keyboard and a table reach it too. The word over the columns is
 * said beside the title, so a column named only by a number ("3") reads as what it counts
 * ("3 · Months since joining"), with any note of its own after it.
 */
function stopOf(place: Spot | Cell, data: GridData, at: GridAt): HoverStop {
	const row = data.rows[place.row]?.label ?? "";
	const column = data.columns[place.column];
	const middle = { x: place.box.x + place.box.width / 2, y: place.box.y + place.box.height / 2 };
	const value = "value" in place ? place : undefined;
	const stop = {
		key: place.key,
		cell: [place.row, place.column] as const,
		...middle,
		title: `${row} · ${column?.label ?? ""}`,
		...noteOf([at.columnTitle, column?.note]),
		band: place.box,
	};
	// The cell's value is written when the stop is first read: a grid of 100,000 cells writes none to be drawn.
	return lazyStop(stop, () =>
		value === undefined
			? []
			: [
					{
						key: "value",
						label: at.measure.label,
						value: cellText(data, at.measure, value),
						color: colorOf(value, at),
						...middle,
					},
				],
	);
}

/** What is said beside a cell's title: the words given, those there are, one after another. */
function noteOf(said: readonly (string | undefined)[]): { note?: string } {
	const notes = said.filter((one) => one !== undefined);
	return notes.length === 0 ? {} : { note: notes.join(", ") };
}

/** Every place of the rows drawn, a cell or an empty one, in the grid's order: row by row. */
export const stopsOf = (layout: Pick<GridLayout, "filled" | "empty">, data: GridData, at: GridAt) =>
	[...layout.filled, ...layout.empty]
		.toSorted((a, b) => a.row - b.row || a.column - b.column)
		.map((place) => stopOf(place, data, at));

/** What a grid's words are written with. */
export type Wording = { measure: Measure };

/** Every cell with a value: its row, its column, its value, and its place. */
const valuedCells = (data: GridData) =>
	data.rows.flatMap((row, r) =>
		data.columns.flatMap((column, c) => {
			const value = data.values[r]?.[c] ?? null;
			return value === null ? [] : [{ row, column, value, at: { row: r, column: c } }];
		}),
	);

type Valued = ReturnType<typeof valuedCells>;

/**
 * The cell with the highest value (`way` 1) or the lowest (`way` -1) among `cells`, named as a
 * pointer finds it; nothing when the two at that end read alike. The two are the ends the
 * shades run between.
 */
function endOf(
	cells: Valued,
	at: { data: GridData; measure: Measure },
	way: 1 | -1,
): string | undefined {
	const { data, measure } = at;
	const end = topAsWritten(
		cells,
		(cell) => way * cell.value,
		(value) => measure.text(way * value),
	);
	if (end === undefined) return undefined;
	// A cell is written in the host's own words where it gives them, and it is by what is written
	// that a cell reads alone: among cells written alike none is named, whatever their values.
	const written = (cell: Valued[number]) =>
		cellText(data, measure, { ...cell.at, value: cell.value });
	const words = written(end);
	if (cells.some((cell) => cell !== end && written(cell) === words)) return undefined;
	return `${way > 0 ? "Highest" : "Lowest"}: ${end.row.label} · ${end.column.label}, ${words}`;
}

/** The grid in words: what it is of, its rows and how many have room, its columns, its highest and lowest cells, and how many cells are empty. */
export function describeGrid(data: GridData, at: Wording & { shown: number }): string {
	const cells = data.rows.flatMap((_row, r) =>
		data.columns.map((_column, c) => data.values[r]?.[c] ?? null),
	);
	// The cells with a value are gathered once, for the highest and the lowest alike.
	const valued = valuedCells(data);
	return summary(
		[
			`Heatmap of ${at.measure.label}`,
			shownOf(data.rows.length, at.shown, "row"),
			counted(data.columns.length, "column"),
		],
		[
			data.mergeNote,
			endOf(valued, { data, measure: at.measure }, 1),
			endOf(valued, { data, measure: at.measure }, -1),
			noValue(cells.filter((v) => v === null).length, "cell"),
		],
	);
}

/** The words that head a grid's table: what its values are, and the words over its rows and columns. */
type Heads = { heading: string; down: string | undefined; across: string | undefined };

/**
 * How the grid's one-cell stops are read as a table and traversed by keyboard. The table is
 * headed as the picture is: the word over the rows' names and the word over the columns'.
 */
export function matrixOf(data: GridData, rows: readonly Named[], heads: Heads) {
	return {
		...heads,
		rowMajor: true,
		rows: rows.map((row) => ({ key: keyOf(row), label: row.label })),
		columns: data.columns.map((column) => ({
			key: keyOf(column),
			label: [column.label, column.note].filter(Boolean).join(" · "),
		})),
	};
}
