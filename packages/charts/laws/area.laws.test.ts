import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { areaChart, type Curve, type TimeTable } from "../src/index";
import { settled } from "./arbitraries";
import { bandsOffData } from "./drawn";
import { columnsOffData } from "./drawn-columns";
import { pastOther } from "./drawn-other";
import { of } from "./scene";
import { areaLook, type Chart, charts, NOTES, nameLaws, timeLaws } from "./time";
import { adding, asShares, shareLaws } from "./time-shares";

/**
 * An area chart keeps every law of a chart, stacked or as shares. Where every series keeps one
 * sign it draws each band as thick at each stop as its value (as shares, its share of the
 * stop's whole), every stack ending at the whole. Where some series changes sign it draws no
 * band: a band from a gain to a loss would cross the others, so the table is drawn as columns,
 * each as tall as its value.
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
				expect(columnsOffData(scene, given, true)).toEqual([]);
			}),
		);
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
		);
	});

	it("draws a table where some series changes sign as columns of shares, and no band", () => {
		fc.assert(
			fc.property(crossings, ({ table, env, header, look }) => {
				const given = adding(table);
				const scene = shares(given, { ...header, ...look }, env);
				expect(of(scene, "band", "path")).toEqual([]);
				expect(columnsOffData(scene, asShares(given), true)).toEqual([]);
			}),
		);
	});
});

describe("an area chart of several series", () => {
	nameLaws((table, options, env) => areaChart(table, areaLook(options), env));
	nameLaws(shares);
});
