import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { type GridData, gridChart, keyOf, pairKey, type Scene } from "../src/index";
import { numbers, roomyEnvs, settled, unfinite } from "./arbitraries";
import { cellsOffData, outlinesOff } from "./drawn-rows";
import { grids } from "./grid-cases";
import { asRows, countsTheRest } from "./row-bars";
import { noValueSaid, of, stopsOf } from "./scene";
import { type Drawn, sceneLaws } from "./scene-laws";
import { paintsOff, palette } from "./scene-reads";

/**
 * A grid keeps every law of a chart, for any rows and columns: none, one, more rows than fit,
 * labels that repeat, some known by a key, values missing or below zero, a range to shade by,
 * a column of sizes, and any palette place (`grid-cases.ts`). Each cell is in its row and
 * column, as deep as its value and in the chart's own colour, each cell with no value is an
 * outline, and the grid says what had no value.
 */
/** The keys of the cells a grid must draw: those with a value, in the rows it had room for. */
function valuedCells(data: GridData, shown: number): string[] {
	return data.rows
		.slice(0, shown)
		.flatMap((row, r) =>
			data.columns.flatMap((column, c) =>
				settled(data.values[r]?.[c] ?? null) === null ? [] : [pairKey(keyOf(row), keyOf(column))],
			),
		);
}

/** The keys of every place of the rows a grid had room for, row by row: valued or not. */
const placesOf = (data: GridData, shown: number): string[] =>
	data.rows
		.slice(0, shown)
		.flatMap((row) => data.columns.map((column) => pairKey(keyOf(row), keyOf(column))));

/**
 * A grid of as many rows as `firsts`, each with a value: its first cell's, the rest as given.
 * A grid given no columns is given one.
 */
function fewRows(given: GridData, firsts: readonly number[]): GridData {
	return {
		rows: firsts.map((_v, r) => ({ label: `Row ${String(r)}`, ...given.rows[r] })),
		columns: given.columns.length === 0 ? [{ label: "One" }] : given.columns,
		values: firsts.map((first, r) => [first, ...(given.values[r] ?? []).slice(1)]),
	};
}

/** The grid as rows for `countsTheRest`: a row for each name drawn, by the key the name carries, at its height. */
const rowsIn = (scene: Scene) =>
	asRows(
		scene,
		of(scene, "name", "text").map((name) => ({ key: name.key ?? "", y: name.y })),
	);

describe("a grid chart", () => {
	sceneLaws(
		grids.map(
			({ data, env, options }): Drawn => ({
				env,
				draw: () => gridChart(data(false), options, env),
				settled: () => gridChart(data(true), options, env),
				some: data(true).values.some((row) => row.some((v) => v !== null)),
			}),
		),
	);

	it("draws a cell for each value it has room for, and gives a pointer every place of the rows drawn, in order, a value only where there is one", () => {
		fc.assert(
			fc.property(grids, ({ data, env, options }) => {
				const scene = gridChart(data(false), options, env);
				const shown = of(scene, "name", "text").length;
				const valued = stopsOf(scene).filter((stop) => stop.items.length > 0);
				expect(of(scene, "cell", "rect").map((cell) => cell.key)).toEqual(
					valued.map((stop) => stop.key),
				);
				expect(valued.map((stop) => stop.key).toSorted()).toEqual(
					valuedCells(data(false), shown).toSorted(),
				);
				expect(stopsOf(scene).map((stop) => stop.key)).toEqual(placesOf(data(false), shown));
			}),
		);
	});

	it("draws each cell in its row and its column, deeper for a higher value, on one scale", () => {
		fc.assert(
			fc.property(grids, ({ data, env, options: { range: _range, ...unranged } }) => {
				// Shaded by the data's own range, so no value is held at either end of it.
				const scene = gridChart(data(false), unranged, env);
				expect(cellsOffData(scene, data(false))).toEqual([]);
			}),
		);
	});

	it("outlines each cell with no value in the rows it draws, once, and never a cell that has one", () => {
		fc.assert(
			fc.property(grids, ({ data, env, options }) => {
				expect(outlinesOff(gridChart(data(false), options, env), data(false))).toEqual([]);
			}),
		);
	});

	it("shades every cell in the chart's own colour, at its slot", () => {
		fc.assert(
			fc.property(grids, ({ data, env, options }) => {
				const scene = gridChart(data(false), options, env);
				const cells = { keys: of(scene, "cell", "rect").map((cell) => cell.key ?? "") };
				expect(paintsOff(scene, [cells], palette(options.slot ?? 0))).toEqual([]);
			}),
		);
	});

	it("says how many cells had no value", () => {
		fc.assert(
			fc.property(grids, ({ data, env, options }) => {
				const { summary } = gridChart(data(false), options, env);
				const empty = data(true)
					.values.flat()
					.filter((v) => v === null).length;
				expect(noValueSaid(summary, "cell")).toBe(empty);
			}),
		);
	});

	it("with room for all its rows, a few each with a value, names every one and counts none as more", () => {
		fc.assert(
			fc.property(
				grids,
				roomyEnvs,
				fc.array(numbers, { minLength: 1, maxLength: 5 }),
				({ data, options }, env, firsts) => {
					const few = fewRows(data(false), firsts);
					const scene = gridChart(few, options, env);
					expect(of(scene, "name", "text").length).toBe(few.rows.length);
					expect(of(scene, "more", "text")).toEqual([]);
				},
			),
		);
	});

	it("draws the first rows that fit, and counts the rest in one line under them", () => {
		fc.assert(
			fc.property(grids, ({ data, env, options }) => {
				const given = data(false);
				const scene = gridChart(given, options, env);
				expect(
					countsTheRest(
						rowsIn(scene),
						given.rows.map((row) => keyOf(row)),
					),
				).toBe(true);
			}),
		);
	});

	it("writes a number in every cell with a value, or in none", () => {
		fc.assert(
			fc.property(grids, ({ data, env, options }) => {
				const scene = gridChart(data(false), options, env);
				const cells = of(scene, "cell", "rect").length;
				expect([0, cells]).toContain(of(scene, "value", "text").length);
			}),
		);
	});

	it("reads a range lower end first, whichever way round it is given", () => {
		fc.assert(
			fc.property(grids, numbers, numbers, ({ data, env, options }, one, other) => {
				const asked = (range: [number, number]) =>
					JSON.stringify(gridChart(data(false), { ...options, range }, env));
				expect(asked([one, other])).toBe(asked([other, one]));
			}),
		);
	});

	it("shades cells that are all one value above zero as deep as that value among lower ones, never as the lowest", () => {
		fc.assert(
			fc.property(
				grids,
				roomyEnvs,
				fc.double({ min: 1, max: 1e6, noNaN: true }),
				(given, env, value) => {
					const { range: _range, ...options } = given.options;
					const drawn = (values: number[][]) =>
						of(gridChart({ ...TWO_BY_ONE, values }, options, env), "cell", "rect").map(
							(cell) => cell.opacity,
						);
					const [, deepest] = drawn([[0], [value]]);
					expect(drawn([[value], [value]])).toEqual([deepest, deepest]);
				},
			),
		);
	});

	it("shades by the data's own range when a range asked for has an end that is not finite", () => {
		fc.assert(
			fc.property(
				grids,
				numbers,
				unfinite,
				fc.boolean(),
				({ data, env, options }, end, odd, low) => {
					const { range: _range, ...own } = options;
					const range = oddRange(end, odd, low);
					const asked = gridChart(data(false), { ...own, range }, env);
					expect(JSON.stringify(asked)).toBe(JSON.stringify(gridChart(data(false), own, env)));
				},
			),
		);
	});

	it("with its first rows empty and more rows than fit, still names the rows it has room for and counts the rest", () => {
		fc.assert(
			fc.property(grids, roomyEnvs, fc.nat(), ({ data, options }, env, at) => {
				const given = blankedFirst(data(false), at);
				const scene = gridChart(given, options, env);
				const keys = given.rows.map((row) => keyOf(row));
				expect(countsTheRest(rowsIn(scene), keys)).toBe(true);
				expect(of(scene, "name", "text").length > 0).toBe(anyCell(given));
			}),
		);
	});
});

/** Two rows and one column, for a grid whose two cells a law sets itself. */
const TWO_BY_ONE = { rows: [{ label: "A" }, { label: "B" }], columns: [{ label: "X" }] };

/** A range with one end not finite: its low end, or its high. */
const oddRange = (end: number, odd: number, low: boolean): [number, number] =>
	low ? [odd, end] : [end, odd];

/** Whether a grid has a value in any of its cells. */
const anyCell = (data: GridData) =>
	data.values.some((row) => row.some((value) => settled(value) !== null));

/**
 * The grid with its first rows empty, all but the last that has a value: so its first rows to
 * fit may have none while a row past them does. `at` picks how many are emptied.
 */
function blankedFirst(data: GridData, at: number): GridData {
	const last = data.values.findLastIndex((row) => row.some((value) => settled(value) !== null));
	const count = last <= 0 ? 0 : at % (last + 1);
	return {
		...data,
		values: data.values.map((row, r) => (r < count ? row.map(() => null) : row)),
	};
}
