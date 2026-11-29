import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	type Box,
	type HoverStop,
	type MultiplesOptions,
	multiplesChart,
	nearestStop,
	pairKey,
	type Scene,
	type SceneNode,
	type TimeTable,
} from "../src/index";
import { anySlots, envs, headers, references, settledTable, tables } from "./arbitraries";
import { allOf, reach, readsOf, valuesOf } from "./drawn";
import { columnsOffData } from "./drawn-columns";
import { columnsOwed, mergedOwed, mergedSaid } from "./merged";
import { panelsIn } from "./multiples-panels";
import { sharedKeys } from "./multiples-reads";
import { of, stopsOf } from "./scene";
import { LEAST, offScale, type Placed } from "./scene-data";
import { type Drawn, sceneLaws } from "./scene-laws";
import { anyValue, missingIn, missingSaid } from "./time";
import { adding } from "./time-shares";

/**
 * Small multiples of columns keep every law of a chart for any series, any references, any
 * header and any size, shared or each on its own scale; and their own: every panel's columns
 * stand on its zero line, each as tall as its value (or as the average of the buckets that share
 * a column where a bucket's own would be under a pixel), on the scale its numbers name, and on
 * one scale for every panel when shared; a pointer in a column finds that panel's value there;
 * each stop is on its own panel under its own key; a column that is an average says so; a
 * measure that does not add up keeps its lines; and the summary says what had no value.
 */

/** Any options small multiples of columns take, but how many panels across. */
const looks = fc
	.record({
		header: headers,
		shared: fc.boolean(),
		references: fc.array(references, { maxLength: 3 }),
		zero: fc.boolean(),
		slot: fc.option(anySlots, { nil: undefined }),
		across: fc.option(fc.integer({ min: 1, max: 8 }), { nil: undefined }),
	})
	.map(
		({ header, slot, across, ...rest }): MultiplesOptions => ({
			...header,
			...rest,
			shape: "columns",
			...(slot === undefined ? {} : { slot }),
			...(across === undefined ? {} : { across }),
		}),
	);

/** Series whose values add up, in any room, asked for columns any way. */
const charts = fc.record({
	table: tables.map((table) => adding(table)),
	env: envs,
	options: looks,
});

/** A panel read off a scene: its series' group, and the plot its stops are lit down; none for a panel no pointer finds. */
type Panel = { group: SceneNode & { kind: "group" }; plot: Box };

/** The panels of a scene that hold a value: each group of a series with the plot its stops name. */
function panelsOf(scene: Scene): Panel[] {
	const plots = new Map(
		stopsOf(scene).flatMap((stop) =>
			stop.plot === undefined ? [] : stop.items.map((item) => [item.key, stop.plot] as const),
		),
	);
	return panelsIn(scene).flatMap((group) => {
		const plot = plots.get(String(group.key));
		return plot === undefined ? [] : [{ group, plot }];
	});
}

/** One panel as a scene of its own, and its one series as a table: what the column laws read. */
function alone(scene: Scene, table: TimeTable, panel: Panel) {
	const sub: Scene = { ...scene, nodes: [panel.group], plot: panel.plot };
	const series = table.series.filter((one) => one.key === panel.group.key);
	const owed = columnsOwed({ x: table.x, series }, sub, false);
	return { sub, owed };
}

/** Every panel whose columns do not stand on its zero line, each as tall as its value on the scale its numbers name. */
const offZero = (scene: Scene, table: TimeTable): string[] =>
	panelsOf(scene).flatMap((panel) => {
		const { sub, owed } = alone(scene, table, panel);
		return columnsOffData(sub, owed, false).map((fault) => `${String(panel.group.key)}: ${fault}`);
	});

/** A panel's bars as heights from its own zero line, below zero for a loss. */
function heightsIn(sub: Scene): Placed[] {
	const zero = of(sub, "zero", "line")[0]?.y1;
	return of(sub, "bar", "rect").map((bar) => ({
		key: bar.key,
		at: zero !== undefined && bar.y < zero ? zero - bar.y : -bar.height,
	}));
}

/** Every way the panels' columns, taken together, are not on one scale from zero: equal values equally tall in every panel. */
function offOneScale(scene: Scene, table: TimeTable): string[] {
	const read = panelsOf(scene).map((panel) => alone(scene, table, panel));
	return offScale(
		read.flatMap(({ sub }) => heightsIn(sub)),
		read.flatMap(({ owed }) => valuesOf(owed)),
		{ zero: 0, least: LEAST, span: reach(allOf(table), { reads: readsOf(table) }) },
	);
}

/**
 * Every column big enough to point at (two pixels each way) whose middle does not find its own
 * panel's value at a bucket drawn in it: the stop found is in the panel's plot, its one value is
 * the panel's series', and that value is marked inside the column.
 */
function misfound(scene: Scene): string[] {
	const hover = scene.hover;
	if (hover === undefined) return [];
	return panelsOf(scene).flatMap((panel) =>
		of({ ...scene, nodes: [panel.group] }, "bar", "rect").flatMap((bar) => {
			if (Math.min(bar.width, bar.height) < 2) return [];
			const stop = nearestStop(hover, bar.x + bar.width / 2, bar.y + bar.height / 2);
			return stop !== undefined && findsIn(stop, bar, panel)
				? []
				: [`${String(bar.key)} finds ${String(stop?.key)}`];
		}),
	);
}

/** Whether a stop is a panel's own, of its series alone, with its value marked across inside a bar. */
function findsIn(stop: HoverStop, bar: { x: number; width: number }, panel: Panel): boolean {
	const [item] = stop.items;
	if (item === undefined || stop.items.length !== 1) return false;
	const inside = item.x >= bar.x && item.x <= bar.x + bar.width;
	return inside && item.key === panel.group.key && stop.plot === panel.plot;
}

/** Whether a point lies in a box, to half a pixel. */
const within = (point: { x: number; y: number }, box: Box) =>
	point.x >= box.x - 0.5 &&
	point.x <= box.x + box.width + 0.5 &&
	point.y >= box.y - 0.5 &&
	point.y <= box.y + box.height + 0.5;

/** Every stop not on its own value's mark, inside the plot it says it is in, with a band down that plot. */
function offPanel(scene: Scene): string[] {
	return stopsOf(scene).flatMap((stop) => {
		const [item] = stop.items;
		const { plot, band } = stop;
		if (item === undefined || plot === undefined || band === undefined) return [stop.key];
		const banded = band.y === plot.y && band.height === plot.height;
		return item.y === stop.y && within(stop, plot) && banded ? [] : [stop.key];
	});
}

/**
 * Every bucket whose stop does not say how many buckets its column averages, panel by panel, and
 * the summary when it does not say how many a column holds: one where none are merged.
 */
function mergedOff(scene: Scene, table: TimeTable): string[] {
	const said = mergedSaid(scene);
	const stops = stopsOf(scene);
	return panelsOf(scene).flatMap((panel) => {
		const { sub } = alone(scene, table, panel);
		const series = table.series.filter((one) => one.key === panel.group.key);
		const owed = mergedOwed({ x: table.x, series }, sub, false);
		// A stop is keyed by its series and its bucket: each bucket's place, by the key of its stop here.
		const places = new Map(
			table.x.buckets.map((bucket, i) => [pairKey(String(panel.group.key), bucket.label), i]),
		);
		const summary =
			said.summary === owed.summary ? [] : [`summary says ${String(said.summary)} a column`];
		const notes = stops.flatMap((stop, i) => {
			const bucket = places.get(stop.key);
			return bucket === undefined || said.stops[i] === owed.stops[bucket]
				? []
				: [`${stop.key} says ${String(said.stops[i])}`];
		});
		return [...summary, ...notes];
	});
}

describe("small multiples of columns", () => {
	sceneLaws(
		charts.map(
			({ table, env, options }): Drawn => ({
				env,
				some: anyValue(table),
				draw: () => multiplesChart(table, options, env),
				settled: () => multiplesChart(settledTable(table), options, env),
			}),
		),
	);

	it("stand every panel's columns on its zero line, each as tall as its value, on the scale its numbers name", () => {
		fc.assert(
			fc.property(charts, ({ table, env, options }) => {
				expect(offZero(multiplesChart(table, options, env), table)).toEqual([]);
			}),
		);
	});

	it("draw every panel's columns on one scale when the panels share one: equal values equally tall in each", () => {
		fc.assert(
			fc.property(charts, ({ table, env, options }) => {
				const scene = multiplesChart(table, { ...options, shared: true }, env);
				expect(offOneScale(scene, table)).toEqual([]);
			}),
		);
	});

	it("find, from the middle of a column, its own panel's value at a bucket drawn in it", () => {
		fc.assert(
			fc.property(charts, ({ table, env, options }) => {
				expect(misfound(multiplesChart(table, options, env))).toEqual([]);
			}),
		);
	});

	it("put each stop on its value's mark, in its own panel, with a band down it, under its own key", () => {
		fc.assert(
			fc.property(charts, ({ table, env, options }) => {
				const scene = multiplesChart(table, options, env);
				expect(offPanel(scene)).toEqual([]);
				expect(sharedKeys(scene)).toEqual([]);
			}),
		);
	});

	it("say how many buckets a column averages, in the summary and beside each bucket, where buckets share a column", () => {
		fc.assert(
			fc.property(charts, ({ table, env, options }) => {
				expect(mergedOff(multiplesChart(table, options, env), table)).toEqual([]);
			}),
		);
	});

	it("say how many series have no value, and how many values are missing inside a series", () => {
		fc.assert(
			fc.property(charts, ({ table, env, options }) => {
				const scene = multiplesChart(table, options, env);
				expect(missingSaid(scene.summary)).toEqual(missingIn(table));
			}),
		);
	});
});

describe("small multiples asked for columns of a measure that does not add up", () => {
	it("draw the lines they draw unasked, mark for mark, and say the same", () => {
		const rates = tables.filter((table) => table.series.some((s) => s.measure.additive === false));
		fc.assert(
			fc.property(rates, envs, looks, (table, env, options) => {
				const { shape: _shape, ...unasked } = options;
				const asked = multiplesChart(table, options, env);
				const lines = multiplesChart(table, unasked, env);
				expect(asked.nodes).toEqual(lines.nodes);
				expect(asked.summary).toBe(lines.summary);
			}),
		);
	});
});
