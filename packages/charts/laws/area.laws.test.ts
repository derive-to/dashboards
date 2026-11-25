import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	areaChart,
	type Curve,
	measure,
	type TimeTable,
	tableMeasure,
	timeBuckets,
} from "../src/index";
import { settled } from "./arbitraries";
import { bandsOffData } from "./drawn";
import { columnsOffData } from "./drawn-columns";
import { pastOther } from "./drawn-other";
import { columnsOwed } from "./merged";
import { of } from "./scene";
import { areaLook, type Chart, charts, NOTES, nameLaws, timeLaws } from "./time";
import { adding, asShares, shareLaws } from "./time-shares";

/**
 * An area chart keeps every law of a chart, stacked or as shares. Where every series keeps one
 * sign it draws each band as thick at each stop as its value (as shares, its share of the
 * stop's whole), every stack ending at the whole. Where some series changes sign it draws no
 * band: a band from a gain to a loss would cross the others, so the table is drawn as columns,
 * each as tall as its value: its column's, where a bucket's own column would be under a pixel
 * wide and several buckets share one (`columnsOwed`, the rule as the laws state it).
 */
const shares: Chart = (table, options, env) =>
	areaChart(table, { ...areaLook(options), arrange: "share" }, env);

timeLaws({
	area: (table, options, env) => areaChart(table, { ...areaLook(options), ...NOTES }, env),
});
timeLaws({ "share area": shares }, { reads: asShares });

/**
 * A look with its curve straight or smooth, as asked: a band's edge passes through its stops
 * either way, where its thickness is read. A step's corners sit between its stops, so a look
 * that asks for steps is drawn straight.
 */
const unstepped = <L extends { curve: Curve }>(look: L): L => ({
	...look,
	curve: look.curve === "step" ? "straight" : look.curve,
});

/** Each series' values with one sign, the one its flag gives: at or above zero, or at or below it. */
const oneSign = (table: TimeTable, losses: readonly boolean[]): TimeTable => ({
	...table,
	series: table.series.map((s, i) => ({
		...s,
		values: s.values.map((v) => (v === null ? v : (losses[i] === true ? -1 : 1) * Math.abs(v))),
	})),
});

/** The table with its first series up then down at its first two buckets: a series that changes sign. */
const crossing = (table: TimeTable): TimeTable => ({
	...table,
	series: table.series.map((s, i) =>
		i === 0 ? { ...s, values: [5, -5, ...s.values.slice(2)] } : s,
	),
});

/** Whether some value of a series lies above zero and another below. */
const changesSign = (values: readonly (number | null)[]) => {
	const kept = values.map((v) => settled(v) ?? 0);
	return kept.some((v) => v > 0) && kept.some((v) => v < 0);
};

/** Charts with a course to draw (an area of one bucket is a column), every series of one sign. */
const courses = fc
	.record({ chart: charts, losses: fc.array(fc.boolean(), { minLength: 7, maxLength: 7 }) })
	.filter(({ chart }) => chart.table.x.buckets.length >= 2)
	.map(({ chart, losses }) => ({
		...chart,
		table: oneSign(chart.table, losses),
	}));

/** A series that changes sign in its first two months, with a few values far apart after them. */
const SOME = new Map([
	[0, 5],
	[1, -5],
	[2, 100],
	[18, 100],
	[23, 100],
	[32, -80_000_000_000.05],
	[35, 100],
]);
/**
 * Two values so small a float holds them in few figures, read as "4.4e-323" and "5e-324": a
 * reader shares them as read, 4.4 of 4.9, not as their binary values, 9 of 10.
 */
const SUBNORMAL = {
	table: {
		x: timeBuckets("2025-04-09", { grain: "day", count: 2 }),
		series: [
			{ key: "s0", label: "", slot: 0, values: [100, 4.4e-323], measure: measure("Value") },
			{ key: "s1", label: "", slot: 0, values: [0, 5e-324], measure: measure("Value") },
		],
	},
	env: { width: 120, height: 172, measure: tableMeasure, locale: "en-US" },
	header: {},
	look: { curve: "straight" as const, zero: false },
};

/** A picture narrower than forty columns can stand in. */
const NARROW = { width: 120, height: 163, measure: tableMeasure, locale: "en-US" };

/** Charts with a course to draw whose first series changes sign. */
const crossings = charts
	.filter(({ table }) => table.x.buckets.length >= 2)
	.map((chart) => ({ ...chart, table: crossing(chart.table) }));

describe("an area chart", () => {
	it("draws each band, where every series keeps one sign, as thick at each stop as its value is large, on one scale that its axis names", () => {
		fc.assert(
			fc.property(courses, ({ table, env, header, look }) => {
				const given = adding(table);
				const scene = areaChart(given, areaLook({ ...header, ...unstepped(look) }), env);
				expect(bandsOffData(scene, given)).toEqual([]);
			}),
		);
	});

	it("draws a table where some series changes sign as columns, each as tall as its value, and no band", () => {
		fc.assert(
			fc.property(crossings, ({ table, env, header, look }) => {
				const given = adding(table);
				const scene = areaChart(given, areaLook({ ...header, ...look }), env);
				expect(given.series.some((s) => changesSign(s.values))).toBe(true);
				expect(of(scene, "band", "path")).toEqual([]);
				expect(columnsOffData(scene, columnsOwed(given, scene, true), true)).toEqual([]);
			}),
		);
	});

	// Found by the law above on CI, which then read every column as one bucket's: forty months in
	// a picture 120 wide are drawn two to a column, each as tall as the average of its two.
	it("draws more months than it has pixels for as columns of several, each as tall as their average", () => {
		const months = Array.from({ length: 40 }, (_, i) => ({
			label: new Date(Date.UTC(2025, 2 + i, 9)).toISOString().slice(0, 10),
			from: Date.UTC(2025, 2 + i, 9),
			to: Date.UTC(2025, 3 + i, 9),
		}));
		const values = months.map((_, i) => SOME.get(i) ?? 0);
		const table: TimeTable = {
			x: { grain: "month", buckets: months },
			series: [
				{ key: "s0", label: "", slot: 0, values, measure: measure("Value", { currency: "USD" }) },
			],
		};
		const scene = areaChart(table, areaLook({ curve: "straight", zero: false }), NARROW);
		const owed = columnsOwed(table, scene, true);
		expect(owed.x.buckets.length).toBeLessThan(months.length);
		expect(of(scene, "band", "path")).toEqual([]);
		expect(columnsOffData(scene, owed, true)).toEqual([]);
	});
});

describe("an area chart with Other among its series", () => {
	it("draws Other's band last, wherever it was given: on top of the stack, plain or as shares", () => {
		fc.assert(
			fc.property(courses, ({ table, env, header, look }) => {
				const given = adding(table);
				const options = { ...header, ...unstepped(look) };
				expect(pastOther(areaChart(given, areaLook(options), env), given, true)).toEqual([]);
				expect(pastOther(shares(given, options, env), given, true)).toEqual([]);
			}),
		);
	});
});

describe("an area chart of shares", () => {
	shareLaws(shares);

	it("draws each band, where every series keeps one sign, as thick as its share of the stop's whole, on one scale that its axis names", () => {
		fc.assert(
			fc.property(courses, ({ table, env, header, look }) => {
				const given = adding(table);
				const scene = shares(given, { ...header, ...unstepped(look) }, env);
				expect(bandsOffData(scene, asShares(given))).toEqual([]);
			}),
			{ examples: [[SUBNORMAL]] },
		);
	});

	it("draws a table where some series changes sign as columns of shares, and no band", () => {
		fc.assert(
			fc.property(crossings, ({ table, env, header, look }) => {
				const given = adding(table);
				const scene = shares(given, { ...header, ...look }, env);
				expect(of(scene, "band", "path")).toEqual([]);
				expect(columnsOffData(scene, columnsOwed(asShares(given), scene, true), true)).toEqual([]);
			}),
		);
	});
});

describe("an area chart of several series", () => {
	nameLaws((table, options, env) => areaChart(table, areaLook(options), env));
	nameLaws(shares);
});

/** Tables of stacked counts with holes: the first series has a value at every stop, the rest may not. */
const gappy = fc
	.record({
		count: fc.integer({ min: 2, max: 24 }),
		rows: fc.array(fc.array(fc.option(fc.integer({ min: 0, max: 500 }), { nil: null })), {
			minLength: 1,
			maxLength: 4,
		}),
	})
	.map(({ count, rows }): TimeTable => {
		const visits = measure("Visits", { additive: true });
		const one = (key: string, values: readonly (number | null)[]) => ({
			key,
			label: key,
			measure: visits,
			values: Array.from({ length: count }, (_v, i) => values[i] ?? null),
		});
		return {
			x: timeBuckets("2024-01-01", { grain: "day", count }),
			series: [
				one(
					"s0",
					Array.from({ length: count }, () => 10),
				),
				...rows.map((r, s) => one(`s${String(s + 1)}`, r)),
			],
		};
	});

/**
 * Law: a missing value in a stack is zero for stacking. Where some series has a value at a stop,
 * a series without one adds nothing there, so the bands above rest on the band below and every
 * band runs unbroken: a hole would show white between bands that touch, or read as a drop.
 */
describe("an area chart with a missing value among its stacked series", () => {
	it("draws every band as one unbroken run where each stop has a value in some series", () => {
		fc.assert(
			fc.property(gappy, (table) => {
				const scene = areaChart(table, {}, { width: 640, height: 320, measure: tableMeasure });
				const broken = of(scene, "band", "path").filter((n) => (n.d.match(/M/gu) ?? []).length > 1);
				expect(broken).toEqual([]);
			}),
		);
	});
});
