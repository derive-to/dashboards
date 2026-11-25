import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { keyOf, measure as measureOf, pairKey, tableMeasure, treemapChart } from "../src/index";
import {
	anySlots,
	envs,
	headers,
	keyed,
	measures,
	names,
	roomyEnvs,
	rowsOf,
	settled,
	values,
} from "./arbitraries";
import { noValueSaid, of, stopsOf } from "./scene";
import { type Drawn, sceneLaws } from "./scene-laws";
import { paintsOff, palette } from "./scene-reads";
import {
	areasOff,
	belowZero,
	cellsOf,
	cornerOff,
	crowded,
	foldedOf,
	footOwed,
	type Given,
	leftKeys,
	namesOff,
	othersIn,
	ownCells,
	shadesOff,
	smallOf,
	smallOff,
	strayCells,
	unaccounted,
	wordsAstray,
} from "./treemap-cells";

/**
 * A treemap keeps every law of a chart, for any rows: none, one, more than any plot has room
 * for, values missing, not finite, zero or below zero, two with one label, any palette place.
 * Its own laws: every cell's area is its value's share of the plot among the cells drawn, Other's
 * the sum of the rows it holds; cells never overlap, are parted by the gap, lie inside the plot
 * and are large enough to find; the cells of rows and the rows named as left out are exactly the
 * rows given; no word lies outside its cell or touches its edge; a larger value is never paler;
 * the largest is at the top left; every cell wears the chart's colour and Other the grey; parts
 * too small to find even together are left out and named, and take no row's cell with them; and
 * what has no area is said.
 */
const treemaps = fc.record({
	rows: keyed(rowsOf(fc.record({ label: names, value: values }))),
	env: envs,
	header: headers,
	measure: measures,
	slot: anySlots,
});

type Case = typeof treemaps extends fc.Arbitrary<infer T> ? T : never;

const chart = ({ rows, env, header, measure, slot }: Case) =>
	treemapChart(rows, { ...header, measure, slot }, env);

/** Rows each keyed apart from the rest, so a cell is matched to one row by its key. */
const apart = treemaps.map((given) => ({
	...given,
	rows: given.rows.map((row, i) => ({ ...row, key: `#${String(i)}` })),
}));

/** A few rows each with a value of the same order, in a chart with room for them all. */
const roomy = fc.record({
	rows: fc
		.array(fc.integer({ min: 10, max: 100 }), { minLength: 1, maxLength: 5 })
		.map((sizes) => sizes.map((value, i) => ({ label: `R${String(i)}`, value }))),
	env: roomyEnvs,
	header: headers,
	measure: measures,
	slot: anySlots,
});

/** The key Other's cell goes by, stated here: written in two parts, as no row's label reads. */
const OTHER_KEY = pairKey("other", "");

/**
 * A case a law once failed on: every part folded into Other, and a row named as the pointer's
 * own "value" line is keyed, so the grey of Other's line read as that row's colour.
 */
const NAMED_AS_AN_ITEM: Case = {
	rows: [
		{ label: "value", value: 0 },
		{ label: "Small", value: 100 },
		{ label: "Large", value: 9_931_018.5 },
	],
	env: { width: 120, height: 80, measure: tableMeasure, locale: "en-US" },
	header: {},
	measure: measureOf("Value", { currency: "USD" }),
	slot: 0,
};

/**
 * One to three parts far too small to draw beside rows of tens: a billionth of one, so together
 * they are under a pixel square of any plot, and move no cell by more than rounding does.
 */
const slivers = fc
	.array(fc.constant(1e-9), { minLength: 1, maxLength: 3 })
	.map((sizes) => sizes.map((value, i) => ({ label: `Tiny${String(i)}`, value })));

/** A row with no value: it has no cell, and the line under the plot names it. */
const NO_VALUE = { label: "None", value: null };

/** The rows as the laws read them: a value that is not finite is missing. */
const read = (rows: Case["rows"]): Given[] =>
	rows.map((row) => ({ ...row, value: settled(row.value) }));

describe("a treemap", () => {
	sceneLaws(
		treemaps.map(
			(given): Drawn => ({
				env: given.env,
				some: read(given.rows).some((row) => row.value !== null && row.value > 0),
				draw: () => chart(given),
				settled: () => chart({ ...given, rows: read(given.rows) }),
			}),
		),
	);

	it("draws every cell's area as its value's share of the plot, Other's the sum of what it holds", () => {
		fc.assert(
			fc.property(apart, (given) => {
				expect(areasOff(chart(given), read(given.rows))).toEqual([]);
			}),
		);
	});

	it("parts every two cells by the gap, inside the plot, each large enough to find", () => {
		fc.assert(
			fc.property(treemaps, (given) => {
				const scene = chart(given);
				expect(crowded(scene)).toEqual([]);
				expect(strayCells(scene)).toEqual([]);
			}),
		);
	});

	it("draws or names as left out every row given, each once", () => {
		fc.assert(
			fc.property(treemaps, (given) => {
				expect(unaccounted(chart(given), read(given.rows))).toBe(false);
			}),
		);
	});

	it("folds rows into one grey Other cell only when it holds two or more, and says how many", () => {
		fc.assert(
			fc.property(apart, (given) => {
				const scene = chart(given);
				const folded = foldedOf(scene, read(given.rows));
				expect(othersIn(scene)).toBe(Math.min(1, folded));
				expect(folded).not.toBe(1);
				expect(scene.summary.includes(`Other: ${String(folded)} parts`)).toBe(folded > 0);
			}),
		);
	});

	it("leaves out as too small only the smallest rows, with no Other drawn, and says so", () => {
		fc.assert(
			fc.property(apart, (given) => {
				const scene = chart(given);
				const rows = read(given.rows);
				expect(smallOff(scene, rows)).toBe(false);
				expect(scene.summary.includes("Too small to draw: ")).toBe(smallOf(scene, rows) > 0);
			}),
		);
	});

	it("takes no row's cell, and draws no Other, for parts too small to draw even together, and names them", () => {
		fc.assert(
			fc.property(roomy, slivers, (given, tiny) => {
				// Both charts have a line under the plot, so the parts added take no room from the cells.
				const rows = [...given.rows, NO_VALUE];
				const before = chart({ ...given, rows });
				const scene = chart({ ...given, rows: [...rows, ...tiny] });
				expect(ownCells(scene)).toEqual(ownCells(before));
				expect(othersIn(scene)).toBe(othersIn(before));
				expect(leftKeys(scene).filter((key) => key.startsWith("Tiny"))).toEqual(
					leftKeys(scene).length > 0 ? tiny.map((row) => row.label) : [],
				);
			}),
		);
	});

	it("keeps every word clear inside its own cell", () => {
		fc.assert(
			fc.property(treemaps, (given) => {
				expect(wordsAstray(chart(given), given.env.measure)).toEqual([]);
			}),
		);
	});

	it("never draws a larger value paler than a smaller one", () => {
		fc.assert(
			fc.property(apart, (given) => {
				expect(shadesOff(chart(given), read(given.rows))).toEqual([]);
			}),
		);
	});

	it("lays the largest row with a cell of its own at the plot's top left", () => {
		fc.assert(
			fc.property(apart, (given) => {
				expect(cornerOff(chart(given), read(given.rows))).toBe(false);
			}),
		);
	});

	it("draws every row's cell in the chart's own colour at its slot and Other in grey, and what a pointer finds in each", () => {
		fc.assert(
			fc.property(treemaps, (given) => {
				const rows = given.rows.map((row) => ({ keys: [keyOf(row)] }));
				// Other is a thing too, in its grey: a chart may be Other alone, and its stop is no row's.
				const things = [...rows, { keys: [OTHER_KEY], other: true }];
				expect(paintsOff(chart(given), things, palette(given.slot))).toEqual([]);
			}),
			{ examples: [[NAMED_AS_AN_ITEM]] },
		);
	});

	it("gives a pointer one stop for each cell, under the cell's key", () => {
		fc.assert(
			fc.property(treemaps, (given) => {
				const scene = chart(given);
				const stops = stopsOf(scene).map((stop) => stop.key);
				expect(stops).toEqual(cellsOf(scene).map((cell) => cell.key));
			}),
		);
	});

	it("counts in its summary every row with no value, names every row below zero, and names them under the plot", () => {
		fc.assert(
			fc.property(treemaps, (given) => {
				const scene = chart(given);
				const rows = read(given.rows);
				const none = rows.filter((row) => row.value === null).length;
				const below = rows.some((row) => belowZero(row));
				expect(noValueSaid(scene.summary, "part")).toBe(none);
				expect(scene.summary.includes("Below zero, not drawn:")).toBe(below);
				expect(of(scene, "more", "text").length).toBe(footOwed(scene, rows));
			}),
		);
	});

	it("draws every row as a cell of its own when a few of one order have the room", () => {
		fc.assert(
			fc.property(roomy, (given) => {
				const scene = chart(given);
				expect(
					cellsOf(scene)
						.map((cell) => cell.key)
						.toSorted(),
				).toEqual(given.rows.map((row) => row.label).toSorted());
				expect(scene.left).toBeUndefined();
			}),
		);
	});

	it("writes every name as its row's words, or cut with its whole kept", () => {
		fc.assert(
			fc.property(treemaps, (given) => {
				expect(namesOff(chart(given), read(given.rows))).toEqual([]);
			}),
		);
	});
});
