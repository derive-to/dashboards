import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	type GridData,
	gridChart,
	keyOf,
	type Measure,
	pairKey,
	type Scene,
	type Value,
} from "../src/index";
import { settled } from "./arbitraries";
import { grids } from "./grid-cases";
import { stopsOf } from "./scene";

/**
 * A grid's summary names its highest cell as a pointer finds it, "Highest: row · column,
 * value", worked out from the data given (any grid of `grid-cases.ts`); and names none when the two highest read alike, so
 * it never calls one of two equals the highest. It names its lowest cell the same way, so a
 * reader who cannot see the shades hears the two ends they run between.
 */

/** Every cell with a value, highest first: its row, its column and its value. */
function ranked(data: GridData<Value>) {
	return data.rows
		.flatMap((row, r) =>
			data.columns.flatMap((column, c) => {
				const value = settled(data.values[r]?.[c] ?? null);
				return value === null ? [] : [{ row, column, value }];
			}),
		)
		.toSorted((a, b) => b.value - a.value);
}

/** What the summary must say of the highest cell: nothing of fewer than two cells, or when the top two read alike. */
function highestOwed(data: GridData<Value>, measure: Measure): string | undefined {
	const [top, next] = ranked(data);
	if (top === undefined || next === undefined) return undefined;
	if (measure.text(next.value) === measure.text(top.value)) return undefined;
	return `Highest: ${top.row.label} · ${top.column.label}, ${measure.text(top.value)}.`;
}

/**
 * What a pointer finds on the highest cell, as the summary would say it, where that is not what
 * the summary owes: nothing when there is no highest, or its cell is not drawn, or another
 * cell of the data shares its key (drawn or not: with more rows than fit, the one drawn may be
 * the other).
 */
function foundOtherwise(scene: Scene, data: GridData<Value>, owed: string | undefined): string[] {
	const [top] = ranked(data);
	if (top === undefined || owed === undefined) return [];
	const key = pairKey(keyOf(top.row), keyOf(top.column));
	// Two cells of one row and one column label share a key: neither is known to be the highest.
	const alike =
		data.rows.filter((row) => keyOf(row) === keyOf(top.row)).length *
		data.columns.filter((column) => keyOf(column) === keyOf(top.column)).length;
	const stops = stopsOf(scene).filter((stop) => stop.key === key);
	if (alike !== 1 || stops.length !== 1) return [];
	return stops
		.flatMap((stop) => stop.items.map((item) => `Highest: ${stop.title}, ${item.value}.`))
		.filter((found) => found !== owed);
}

/** Whether a summary says what it owes of the highest cell: that sentence, or no highest at all. */
const saysHighest = (summary: string, owed: string | undefined) =>
	owed === undefined ? !summary.includes("Highest: ") : summary.includes(owed);

/** What the summary must say of the lowest cell: nothing of fewer than two cells, or when the lowest two read alike. */
function lowestOwed(data: GridData<Value>, measure: Measure): string | undefined {
	const [low, next] = ranked(data).toReversed();
	if (low === undefined || next === undefined) return undefined;
	if (measure.text(next.value) === measure.text(low.value)) return undefined;
	return `Lowest: ${low.row.label} · ${low.column.label}, ${measure.text(low.value)}.`;
}

describe("a grid chart's summary", () => {
	it("names its lowest cell, once, and none when the lowest two read alike", () => {
		fc.assert(
			fc.property(grids, ({ data, env, options }) => {
				const given = data(false);
				const { summary } = gridChart(given, options, env);
				const owed = lowestOwed(given, options.measure);
				expect(summary.split("Lowest: ").length - 1).toBe(owed === undefined ? 0 : 1);
				expect(owed === undefined || summary.includes(owed)).toBe(true);
			}),
		);
	});

	it("names its highest cell as a pointer finds it, and none when the top two read alike", () => {
		fc.assert(
			fc.property(grids, ({ data, env, options }) => {
				const given = data(false);
				const scene = gridChart(given, options, env);
				const owed = highestOwed(given, options.measure);
				expect(saysHighest(scene.summary, owed)).toBe(true);
				expect(foundOtherwise(scene, given, owed)).toEqual([]);
			}),
		);
	});
});
