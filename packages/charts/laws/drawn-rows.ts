import {
	type BarRow,
	type BarSort,
	type GridData,
	keyOf,
	type Measure,
	pairKey,
	type Scene,
	type Value,
} from "../src/index";
import { MARK } from "../src/theme";
import { settled } from "./arbitraries";
import { noZero, owed, reach } from "./drawn";
import { LEAST_BAR, lengthsOff, shownRows } from "./row-bars";
import { of, strengthIn } from "./scene";
import { offScale } from "./scene-data";
import { barsFromZero } from "./scene-reads";

// Each mark of the two kinds of rows read off its scene and paired with the datum it stands for,
// for `offScale`: a bar's length from zero, a cell's shade and place. Which rows a chart of rows
// owes is the shared rule's (`shownRows` in `row-bars.ts`).

/**
 * Rows in the order a chart of ranked bars draws them, worked out apart from the chart: Other
 * last; by value, largest first and rows with none after them, or as given; ties as given.
 */
function asRanked(rows: readonly BarRow<Value>[], sort: BarSort): BarRow<Value>[] {
	const group = (row: BarRow<Value>) => {
		if (row.other === true) return 2;
		return sort === "value" && settled(row.value) === null ? 1 : 0;
	};
	const size = (row: BarRow<Value>) => (sort === "value" ? (settled(row.value) ?? 0) : 0);
	return rows.toSorted((a, b) => group(a) - group(b) || size(b) - size(a));
}

/**
 * Ranked bars, each as long from zero as its row's value, by the row's key; rows' keys must be
 * their own. The rows owed are the first that fit, in the chart's order: as many as it has
 * stops for, each with a value, read from the rows given. A row owed with no bar is a failure.
 * Each bar is read whole from the zero line (`barsFromZero`): one that starts off it is a
 * failure, whatever its length. Lengths are held by the one rule of every bar lying down
 * (`lengthsOff`), on a scale made for
 * every row's value and what it is read against, in the chart's measure (`reads`).
 */
export function barsOffData(
	scene: Scene,
	rows: readonly BarRow<Value>[],
	reads: Measure,
	sort: BarSort = "value",
): string[] {
	const [zero] = of(scene, "zero", "line");
	const bars = of(scene, "bar", "rect");
	const shown = shownRows(asRanked(rows, sort), scene);
	const data = owed(
		scene,
		shown.rows.flatMap((row) => {
			const value = settled(row.value);
			return value === null ? [] : [{ key: keyOf(row), value }];
		}),
	);
	if (zero === undefined) return [...shown.astray, ...noZero(data)];
	const read = barsFromZero(bars, { zero: zero.x1, least: LEAST_BAR });
	const values = rows.flatMap((row) => [row.value, row.against ?? null]);
	return [...shown.astray, ...read.adrift, ...lengthsOff(read.marks, data, { values, reads })];
}

/**
 * A cell's shade as its strength says it: the strength past the palest, as a share of the way
 * from the palest to the colour itself, which is on one scale with the values.
 */
const shadeAt = (strength: number) => Math.max(0, strength - MARK.palest) / (1 - MARK.palest);

/** A grid's cells: deeper for a higher value, and each in its row and its column, in order. */
export function cellsOffData(scene: Scene, data: GridData<Value>): string[] {
	const cells = of(scene, "cell", "rect");
	// A grid shows the first rows that fit, each named: every value in them is owed a cell.
	const names = of(scene, "name", "text").map((name) => name.key ?? "");
	const shown = shownRows(data.rows, scene, names);
	const given = shown.rows.flatMap((row, r) =>
		data.columns.flatMap((column, c) => {
			const value = settled(data.values[r]?.[c] ?? null);
			return value === null ? [] : [{ key: pairKey(keyOf(row), keyOf(column)), value, r, c }];
		}),
	);
	const along = (
		at: (cell: (typeof cells)[number]) => number,
		value: (d: (typeof given)[number]) => number,
		span?: number,
	) =>
		offScale(
			cells.map((cell) => ({ key: cell.key, at: at(cell) })),
			given.map((d) => ({ key: d.key, value: value(d) })),
			span === undefined ? {} : { span, preserveSubnormals: true },
		);
	return [
		...shown.astray,
		...along(
			(cell) => shadeAt(strengthIn(cell)),
			(d) => d.value,
			reach(data.values.flat(), { zero: false }),
		),
		...along(
			(cell) => cell.x,
			(d) => d.c,
		),
		...along(
			(cell) => cell.y,
			(d) => d.r,
		),
	];
}

/**
 * Every way a grid's outlines break "a cell with no value is drawn as an outline": one for each
 * place of the rows drawn (each named) that has no value, by the key it carries, read from the
 * data given; and none for a place that has one. An outline is how an empty cell is told from
 * a low value, so one too few, one too many and one on a value are each a fault.
 */
export function outlinesOff(scene: Scene, data: GridData<Value>): string[] {
	const names = of(scene, "name", "text").map((name) => name.key ?? "");
	const rows = shownRows(data.rows, scene, names).rows;
	const empty = rows.flatMap((row, r) =>
		data.columns.flatMap((column, c) =>
			settled(data.values[r]?.[c] ?? null) === null ? [pairKey(keyOf(row), keyOf(column))] : [],
		),
	);
	// An empty cell is an outline, or a dash where the cells' numbers are written.
	const drawn = [...of(scene, "grid", "rect"), ...of(scene, "grid", "text")].map(
		(mark) => mark.key ?? "",
	);
	return JSON.stringify(drawn.toSorted()) === JSON.stringify(empty.toSorted())
		? []
		: [`outlines ${JSON.stringify(drawn)} for empty cells ${JSON.stringify(empty)}`];
}
