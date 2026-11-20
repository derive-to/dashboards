import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { areaChart, lineChart, type Scene, type TimeTable } from "../src/index";
import { POINTS_PER_COLUMN } from "../src/marks/budget";
import { type Long, type LongChart, longCharts, unbroken } from "./long";
import {
	bandThinOff,
	columnsOf,
	EACH,
	EACH_BAND,
	foundOffScale,
	foundOffStack,
	lineThinOff,
	PIECES,
	PIECES_BAND,
	stopsOff,
} from "./thin-reads";
import { adding } from "./time-shares";

/**
 * A chart of more points than pixels draws what its pixels can show and no more: each unbroken
 * piece of a line passes through at most four points in a pixel column (its first, least, most
 * and last there), every one of them a value of its series, and every column's least and most
 * value among them, so no spike is lost. A band keeps the same of each of its edges. What a
 * pointer finds is not thinned: every bucket has its stop and its own value, at its own height.
 */

/** A long series draws slowly: fewer runs than a law of a few buckets, each of thousands of values. */
const RUNS = { numRuns: 40 };

const lines: LongChart = ({ table, env, header, curve }) =>
	lineChart(table, { ...header, curve }, env);

/**
 * A long table as a stacked area draws it in bands: read in a measure that adds up (a rate is
 * drawn as lines), with nothing below zero (a series that changes sign is drawn as columns).
 */
const above = (table: TimeTable): TimeTable =>
	adding({
		...table,
		series: table.series.map(({ previous: _previous, ...s }) => ({
			...s,
			values: s.values.map((v) => (v === null ? null : Math.abs(v))),
		})),
	});

const areas: LongChart = ({ table, env, header, curve }) =>
	areaChart(above(table), { ...header, curve }, env);

/** How many points a step adds to each one a line passes through: its corner. */
const cornered = (long: Long) => (long.curve === "step" ? 2 : 1);

/** The most points a path of a line may pass through: four to a pixel column of each unbroken piece. */
const lineMost = (long: Long, scene: Scene) =>
	EACH * (unbroken(long.table) ? 1 : PIECES) * columnsOf(scene) * cornered(long);

/**
 * How many pixels wide a band keeps its least and most in: one while its places fit the mark
 * budget, else as wide as six places of three points (two edges and a line) a band need.
 */
const bandStep = (long: Long, scene: Scene) => {
	const points = 3 * long.table.series.length;
	const density = long.table.x.buckets.length / Math.max(1, scene.plot.width);
	return points * density > POINTS_PER_COLUMN
		? Math.max(1, Math.ceil((points * EACH_BAND) / POINTS_PER_COLUMN))
		: 1;
};

/** The most points a band's path may pass through: six places to a column of each unbroken piece, on each of its two edges. */
const bandMost = (long: Long, scene: Scene) =>
	2 *
	EACH_BAND *
	(unbroken(long.table) ? 1 : PIECES_BAND) *
	(Math.ceil(columnsOf(scene) / bandStep(long, scene)) + 1) *
	cornered(long);

/** Every way the lines of a long chart are not thinned as they must be, series by series. */
function linesOff(long: Long, scene: Scene): string[] {
	const how = { curve: long.curve, most: lineMost(long, scene) };
	return long.table.series.flatMap((s) => lineThinOff(scene, s.key, how));
}

/** Every way the bands of a long chart are not thinned as they must be, series by series. */
function bandsOff(long: Long, scene: Scene): string[] {
	const how = { curve: long.curve, most: bandMost(long, scene), step: bandStep(long, scene) };
	return long.table.series.flatMap((s) => bandThinOff(scene, s.key, how));
}

describe("a line chart of more points than pixels", () => {
	it("draws each line through at most four points to a pixel column of each unbroken piece, every one a value of its series, every column's least and most among them", () => {
		fc.assert(
			fc.property(longCharts, (long) => {
				expect(linesOff(long, lines(long))).toEqual([]);
			}),
			RUNS,
		);
	});

	it("finds every bucket's own value, as it is written and at its height on one scale, however few the line passes through", () => {
		fc.assert(
			fc.property(longCharts, (long) => {
				const scene = lines(long);
				expect(stopsOff(scene, long.table)).toEqual([]);
				expect(foundOffScale(scene, long.table)).toEqual([]);
			}),
			RUNS,
		);
	});
});

describe("a stacked area chart of more points than pixels", () => {
	it("draws each band through at most six places to a pixel column of each unbroken piece on each edge, every column's least and most among them", () => {
		fc.assert(
			fc.property(longCharts, (long) => {
				expect(bandsOff(long, areas(long))).toEqual([]);
			}),
			RUNS,
		);
	});

	it("finds every bucket's own value, as it is written and as thick as it is large on one scale", () => {
		fc.assert(
			fc.property(longCharts, (long) => {
				const scene = areas(long);
				expect(stopsOff(scene, above(long.table))).toEqual([]);
				expect(foundOffStack(scene, above(long.table))).toEqual([]);
			}),
			RUNS,
		);
	});
});
