import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { columnChart } from "../src/index";
import { columnsOffData, misfound } from "./drawn-columns";
import { pastOther } from "./drawn-other";
import { columnsOwed } from "./merged";
import { type Chart, charts, columnLook, NOTES, nameLaws, timeLaws } from "./time";
import { adding, asShares, shareLaws } from "./time-shares";

/**
 * A column chart keeps every law of a chart, stacked, side by side or as shares; it draws each
 * bar as tall as its value, stacked or side by side, on the scale the numbers on its axis name; and as shares each bar as tall as its
 * share of its bucket's whole, every bucket's stack ending at the whole. Where a bucket's own
 * column would be under a pixel wide, the bar is its column's: as tall as the average of the
 * buckets the column holds (`columnsOwed`, the rule as the laws state it).
 */
const shares: Chart = (table, options, env) =>
	columnChart(table, { ...columnLook(options), arrange: "share" }, env);

timeLaws({
	column: (table, options, env) => columnChart(table, { ...columnLook(options), ...NOTES }, env),
	"grouped column": (table, options, env) =>
		columnChart(table, { ...columnLook(options), arrange: "grouped" }, env),
});
timeLaws({ "share column": shares }, { reads: asShares });

describe("a column chart", () => {
	it("stacks each value as a segment as tall as the value, on one scale from zero that its axis names", () => {
		fc.assert(
			fc.property(charts, ({ table, env, header, look }) => {
				const given = adding(table);
				const scene = columnChart(
					given,
					{ ...columnLook({ ...header, ...look }), arrange: "stacked" },
					env,
				);
				expect(columnsOffData(scene, columnsOwed(given, scene, true), true)).toEqual([]);
			}),
		);
	});

	it("stands each value side by side as a bar from zero as tall as the value, on one scale that its axis names", () => {
		fc.assert(
			fc.property(charts, ({ table, env, header, look }) => {
				const scene = columnChart(
					table,
					{ ...columnLook({ ...header, ...look }), arrange: "grouped" },
					env,
				);
				expect(columnsOffData(scene, columnsOwed(table, scene, false), false)).toEqual([]);
			}),
		);
	});
});

describe("a pointer on a column chart", () => {
	it.each([undefined, -998497382])(
		"finds the series under the pointer in stacked, grouped and share columns (seed %s)",
		(seed) => {
			fc.assert(
				fc.property(charts, ({ table, env, header, look }) => {
					const given = adding(table);
					const draw = (arrange: "stacked" | "grouped" | "share") =>
						columnChart(given, { ...columnLook({ ...header, ...look }), arrange }, env);
					expect(misfound(draw("stacked"), given)).toEqual([]);
					expect(misfound(draw("grouped"), given)).toEqual([]);
					expect(misfound(draw("share"), given)).toEqual([]);
				}),
				seed === undefined ? {} : { seed },
			);
		},
	);
});

describe("a column chart with Other among its series", () => {
	it("draws Other last, wherever it was given: at the far end of a stack from zero, and the last of the columns side by side", () => {
		fc.assert(
			fc.property(charts, ({ table, env, header, look }) => {
				const given = adding(table);
				const draw = (arrange: "stacked" | "grouped" | "share") =>
					columnChart(given, { ...columnLook({ ...header, ...look }), arrange }, env);
				expect(pastOther(draw("stacked"), given, true)).toEqual([]);
				expect(pastOther(draw("share"), given, true)).toEqual([]);
				expect(pastOther(draw("grouped"), given, false)).toEqual([]);
			}),
		);
	});
});

describe("a column chart of shares", () => {
	shareLaws(shares);

	it("stacks each value as a segment as tall as its share of its bucket's whole, on one scale from zero that its axis names", () => {
		fc.assert(
			fc.property(charts, ({ table, env, header, look }) => {
				const given = adding(table);
				const scene = shares(given, { ...header, ...look }, env);
				expect(columnsOffData(scene, columnsOwed(asShares(given), scene, true), true)).toEqual([]);
			}),
		);
	});
});

describe("a column chart of several series", () => {
	nameLaws((table, options, env) => columnChart(table, columnLook(options), env));
	nameLaws(shares);
});
