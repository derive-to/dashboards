import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { gridChart } from "../src/kinds/grid";
import { sized, texts, usd } from "./helpers";

// Laws of a grid whose rows are names (`keepLargest`): where they do not all fit, the rows
// drawn are those with the most in them, in the order given. Without it the first are drawn.

const NAMES = Array.from({ length: 24 }, (_v, i) => `Queue ${String.fromCodePoint(65 + i)}`);

const gridArb = fc
	.record({
		count: fc.integer({ min: 2, max: 24 }),
		columns: fc.integer({ min: 1, max: 6 }),
		height: fc.integer({ min: 120, max: 420 }),
	})
	.chain(({ count, columns, height }) =>
		fc.record({
			height: fc.constant(height),
			columns: fc.constant(
				Array.from({ length: columns }, (_v, i) => ({ label: `W${String(i + 1)}` })),
			),
			rows: fc.constant(NAMES.slice(0, count).map((label) => ({ label }))),
			values: fc.array(
				fc.array(fc.option(fc.integer({ min: 0, max: 900 }), { nil: null }), {
					minLength: columns,
					maxLength: columns,
				}),
				{ minLength: count, maxLength: count },
			),
		}),
	);

type Grid = {
	rows: { label: string }[];
	columns: { label: string }[];
	values: (number | null)[][];
};

/** The rows a grid draws, by name, in the order drawn. */
const drawnRows = (grid: Grid, height: number, keepLargest: boolean) => {
	const scene = gridChart(
		grid,
		{ measure: usd, ...(keepLargest ? { keepLargest } : {}) },
		sized(420, height),
	);
	const names = new Set(grid.rows.map((row) => row.label));
	return texts(scene, "name").filter((text) => names.has(text));
};
const totalOf = (grid: Grid, label: string) =>
	(grid.values[grid.rows.findIndex((row) => row.label === label)] ?? []).reduce<number>(
		(sum, value) => sum + (value ?? 0),
		0,
	);

describe("a grid of named rows that do not all fit", () => {
	it("draws as many rows as the first-rows grid, each with at least as much as any left out", () => {
		fc.assert(
			fc.property(gridArb, ({ height, ...grid }) => {
				const first = drawnRows(grid, height, false);
				const largest = drawnRows(grid, height, true);
				expect(largest.length).toBe(first.length);
				const kept = new Set(largest);
				const least = Math.min(...largest.map((label) => totalOf(grid, label)));
				const most = Math.max(
					Number.NEGATIVE_INFINITY,
					...grid.rows.filter((row) => !kept.has(row.label)).map((row) => totalOf(grid, row.label)),
				);
				fc.pre(largest.length > 0);
				expect(least).toBeGreaterThanOrEqual(most);
			}),
		);
	});

	it("keeps the drawn rows in the order given", () => {
		fc.assert(
			fc.property(gridArb, ({ height, ...grid }) => {
				const largest = drawnRows(grid, height, true);
				const places = largest.map((label) => grid.rows.findIndex((row) => row.label === label));
				expect(places).toEqual(places.toSorted((a, b) => a - b));
			}),
		);
	});

	it("draws the first rows where every row fits or the rows have an order of their own", () => {
		fc.assert(
			fc.property(gridArb, ({ height, ...grid }) => {
				const first = drawnRows(grid, height, false);
				expect(first).toEqual(grid.rows.slice(0, first.length).map((row) => row.label));
			}),
		);
	});
});
