import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { columnChart, type Scene, type TimeTable } from "../src/index";
import { columnsOffData } from "./drawn-columns";
import { type Long, longCharts } from "./long";
import { columnsOwed, mergedOwed, mergedSaid, overlapping } from "./merged";
import { of } from "./scene";
import { columnsOf, stopsOff } from "./thin-reads";
import { adding } from "./time-shares";

/**
 * A column chart of more buckets than pixels draws no column over the next: where a bucket's
 * own column would be under a pixel wide (side by side, under a pixel a series), neighbouring
 * buckets share a column as tall as the average of their values, so it draws no more columns
 * than its plot has pixels. It says so, in its summary and beside each bucket a pointer finds,
 * and every bucket still has its stop with its own value.
 */

/** A long series draws slowly: fewer runs than a law of a few buckets, each of thousands of values. */
const RUNS = { numRuns: 40 };

/** A way of arranging columns, and the table it is drawn from: only values that add up are stacked. */
type Way = {
	stacked: boolean;
	arrange: "stacked" | "grouped";
	reads: (table: TimeTable) => TimeTable;
};

const WAYS: readonly Way[] = [
	{ stacked: true, arrange: "stacked", reads: adding },
	{ stacked: false, arrange: "grouped", reads: (table) => table },
];

/** A long chart drawn as columns one way: the table it is drawn from, and its scene. */
function drawn(long: Long, way: Way): { table: TimeTable; scene: Scene } {
	const table = way.reads(long.table);
	return { table, scene: columnChart(table, { ...long.header, arrange: way.arrange }, long.env) };
}

/** How many bars a chart may draw: one for each series in each pixel column of its plot. */
const mostBars = (scene: Scene, table: TimeTable) => columnsOf(scene) * table.series.length;

describe.each(WAYS)("a column chart of more buckets than pixels, $arrange", (way) => {
	it("draws no column over the one before it, and no more columns than its plot has pixels", () => {
		fc.assert(
			fc.property(longCharts, (long) => {
				const { table, scene } = drawn(long, way);
				expect(overlapping(scene, table, way.stacked)).toEqual([]);
				expect(of(scene, "bar", "rect").length).toBeLessThanOrEqual(mostBars(scene, table));
			}),
			RUNS,
		);
	});

	it("draws each column as tall as the average of the buckets it holds, the fewest that make it a pixel wide, on one scale that its axis names", () => {
		fc.assert(
			fc.property(longCharts, (long) => {
				const { table, scene } = drawn(long, way);
				const owed = columnsOwed(table, scene, way.stacked);
				expect(columnsOffData(scene, owed, way.stacked)).toEqual([]);
			}),
			RUNS,
		);
	});

	it("says its columns are averages: in its summary how many buckets a column holds, and beside each bucket how many its own does", () => {
		fc.assert(
			fc.property(longCharts, (long) => {
				const { table, scene } = drawn(long, way);
				expect(mergedSaid(scene)).toEqual(mergedOwed(table, scene, way.stacked));
			}),
			RUNS,
		);
	});

	it("finds every bucket's own value, as it is written, whatever column it is drawn in", () => {
		fc.assert(
			fc.property(longCharts, (long) => {
				const { table, scene } = drawn(long, way);
				expect(stopsOff(scene, table)).toEqual([]);
			}),
			RUNS,
		);
	});
});
