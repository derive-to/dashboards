import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	type GridData,
	gridChart,
	keyOf,
	measure,
	pairKey,
	renderSvg,
	type Scene,
	tableMeasure,
	treemapChart,
	type Value,
} from "../src/index";
import { numbers, roomyEnvs, settled, unfinite } from "./arbitraries";
import { cellsOffData, outlinesOff } from "./drawn-rows";
import { bestIn, grids } from "./grid-cases";
import { asRows, countsTheRest } from "./row-bars";
import { noValueSaid, of, pathBounds, stopsOf, strengthIn } from "./scene";
import { type Drawn, sceneLaws, wordless } from "./scene-laws";
import { paintsOff, palette } from "./scene-reads";

/** The keys of the cells a grid must draw: those with a value, in the rows it had room for. */
function valuedCells(data: GridData<Value>, shown: number): string[] {
	return data.rows
		.slice(0, shown)
		.flatMap((row, r) =>
			data.columns.flatMap((column, c) =>
				settled(data.values[r]?.[c] ?? null) === null ? [] : [pairKey(keyOf(row), keyOf(column))],
			),
		);
}

/** The keys of every place of the rows a grid had room for, row by row: valued or not. */
const placesOf = (data: GridData<Value>, shown: number): string[] =>
	data.rows
		.slice(0, shown)
		.flatMap((row) => data.columns.map((column) => pairKey(keyOf(row), keyOf(column))));

/**
 * A grid of as many rows as `firsts`, each with a value: its first cell's, the rest as given.
 * A grid given no columns is given one.
 */
function fewRows(given: GridData<Value>, firsts: readonly number[]): GridData<Value> {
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

/** A grid of so many rows and columns, every cell with a value, drawn at the height it asks for. */
function full(rows: number, columns: number, size: { width: number; height: number }): Scene {
	const data = {
		rows: Array.from({ length: rows }, (_v, r) => ({ label: `Row ${String(r)}` })),
		columns: Array.from({ length: columns }, (_v, c) => ({ label: `C${String(c)}` })),
		values: Array.from({ length: rows }, (_v, r) =>
			Array.from({ length: columns }, (_w, c) => (r + 1) * (c + 1)),
		),
	};
	const options = { measure: { label: "Value", tick: String, text: String } };
	const env = { ...size, measure: tableMeasure, locale: "en-US" };
	const asked = gridChart(data, options, env).natural ?? env.height;
	return gridChart(data, options, { ...env, height: asked });
}

/**
 * How a full grid's cells are parted: the room between its first two, and the smaller of the
 * room a cell and its parting take across and down.
 */
function partingIn(scene: Scene): { gap: number; side: number } {
	const [first, beside] = of(scene, "cell", "rect");
	if (first === undefined || beside === undefined) return { gap: 0, side: 0 };
	const gap = Math.round((beside.x - first.x - first.width) * 1e6) / 1e6;
	return { gap, side: Math.min(beside.x - first.x, first.height + gap) };
}

/** The room that parts cells of a side: a tile's, a parting, or a hair. */
const partingFor = (side: number) => (side >= 36 ? 3 : side >= 12 ? 2 : 1);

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

	// A case a law once failed on: a row named "N" beside a column named "aN" keys a cell "1:NaN".
	it("writes no number that is not a number when names spell one", () => {
		const scene = gridChart(
			{ rows: [{ label: "N" }, { label: "" }], columns: [{ label: "aN" }], values: [[0], [0]] },
			{ measure: measure("Value", { currency: "USD" }) },
			{ width: 120, height: 80, measure: tableMeasure, locale: "en-US" },
		);
		expect(renderSvg(scene)).toMatch(/NaN/u);
		expect(wordless(renderSvg(scene))).not.toMatch(/NaN|undefined|Infinity/u);
	});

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

	it("distinguishes zero from the adjacent negative value on the heat scale", () => {
		const data = { ...TWO_BY_ONE, values: [[0], [-Number.MIN_VALUE]] };
		const count = { label: "Count", tick: String, text: String };
		fc.assert(
			fc.property(roomyEnvs, (env) => {
				expect(cellsOffData(gridChart(data, { measure: count }, env), data)).toEqual([]);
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

	it("outlines the one cell that holds the best value, inside that cell, and none where two cells share it, its row is not drawn or the legend has no room to name it", () => {
		fc.assert(
			fc.property(grids, ({ data, env, options }) => {
				const scene = gridChart(data(false), options, env);
				const best = bestIn(data(true), options.measure.better);
				const clean = data(true);
				const key =
					best === undefined
						? undefined
						: pairKey(
								keyOf(clean.rows[best.row] ?? { label: "" }),
								keyOf(clean.columns[best.column] ?? { label: "" }),
							);
				const cell = of(scene, "cell", "rect").find((drawn) => drawn.key === key);
				const outlines = of(scene, "best", "path");
				// One outline exactly when the best cell is drawn and the legend says what the
				// outline means, and it lies within that cell. An outline with no key reads as a
				// selection, or as one more empty cell.
				const word = options.measure.better === "down" ? "Lowest" : "Highest";
				const keyed = of(scene, "legend", "text").some((said) => said.text === word);
				expect(outlines).toHaveLength(cell !== undefined && keyed ? 1 : 0);
				const boxes = outlines.flatMap((outline) => pathBounds(outline.d));
				const outside = boxes.filter(
					(box) =>
						cell === undefined ||
						box.left < cell.x ||
						box.top < cell.y ||
						box.right > cell.x + cell.width ||
						box.bottom > cell.y + cell.height,
				);
				expect(outside).toEqual([]);
			}),
		);
	});

	it("parts cells as large as tiles by more than a parting, smaller ones by a parting, and any too small for one by a hair", () => {
		// Every width with every count of rows and of columns, each cell with a value, at the height asked for.
		const world = [160, 320, 480, 900].flatMap((width) =>
			[2, 4, 7, 12].flatMap((rows) => [3, 5, 14].map((columns) => ({ width, rows, columns }))),
		);
		const gaps = world.map(({ width, rows, columns }) =>
			partingIn(full(rows, columns, { width, height: 400 })),
		);
		expect(gaps).toEqual(gaps.map(({ side }) => ({ gap: partingFor(side), side })));
		expect(new Set(gaps.map(({ gap }) => gap))).toEqual(new Set([1, 2, 3]));
	});

	it.each([
		[4, 49],
		[5, 38.6],
		[8, 28],
	])(
		"drawn at the height it asks for, a grid of %i rows draws cells %i tall: few rows are tiles, many are close",
		(rows, tall) => {
			const [cell] = of(full(rows, 5, { width: 480, height: 400 }), "cell", "rect");
			expect(cell?.height).toBeCloseTo(tall, 6);
		},
	);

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
						of(gridChart({ ...TWO_BY_ONE, values }, options, env), "cell", "rect").map((cell) =>
							strengthIn(cell),
						);
					const [, deepest] = drawn([[0], [value]]);
					expect(drawn([[value], [value]])).toEqual([deepest, deepest]);
				},
			),
		);
	});

	it("shades its deepest cell as deep as its own colour goes, as a treemap's largest cell of that colour, when no cell is below zero", () => {
		fc.assert(
			fc.property(
				roomyEnvs,
				fc.integer({ min: 0, max: 5 }),
				fc.double({ min: 1, max: 1e6, noNaN: true }),
				(env, slot, value) => {
					const visits = measure("Visits");
					const grid = gridChart(
						{ ...TWO_BY_ONE, values: [[0], [value]] },
						{ measure: visits, slot },
						env,
					);
					const tree = treemapChart([{ label: "A", value }], { measure: visits, slot }, env);
					const deepest = (scene: Scene) =>
						Math.max(...of(scene, "cell", "rect").map((cell) => strengthIn(cell)));
					expect(deepest(grid)).toBe(deepest(tree));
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
const anyCell = (data: GridData<Value>) =>
	data.values.some((row) => row.some((value) => settled(value) !== null));

/**
 * The grid with its first rows empty, all but the last that has a value: so its first rows to
 * fit may have none while a row past them does. `at` picks how many are emptied.
 */
function blankedFirst(data: GridData<Value>, at: number): GridData<Value> {
	const last = data.values.findLastIndex((row) => row.some((value) => settled(value) !== null));
	const count = last <= 0 ? 0 : at % (last + 1);
	return {
		...data,
		values: data.values.map((row, r) => (r < count ? row.map(() => null) : row)),
	};
}
