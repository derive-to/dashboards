import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	columnChart,
	measure,
	nearestStop,
	pairKey,
	tableMeasure,
	timeBuckets,
} from "../src/index";
import { columnsOffData, misfound, strayed } from "./drawn-columns";
import { pastOther } from "./drawn-other";
import { columnsOwed } from "./merged";
import { of } from "./scene";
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

	// Found by the law above on CI (seed 1594170406), cut down to twenty months from January 2025
	// with June 2026 missing, three series side by side in a picture 120 wide. A month's own
	// column would be 2.98 wide, under a pixel a series, so months share columns over stretches
	// of 56 days, and the last stretch runs to the end: 104 days from 20 May 2026, 15.4 wide, with
	// July and August drawn in a column from 100.8 to 111.8. July's band was 4.1 wide about its
	// middle, from 105.0, so a pointer in the column's first bar, at 102.1, was in no band and
	// found the nearest middle: May's at 98.1, a month of the column before, with July's at 107.1.
	it("finds a month drawn in the last column from that column's first bar, where the column stands over a month the data skips", () => {
		const all = timeBuckets("2025-01-01", { grain: "month", count: 20 });
		const buckets = all.buckets.filter((bucket) => bucket.label !== "2026-06-01");
		const table = {
			x: { ...all, buckets },
			series: ["s0", "s1", "s2"].map((key, slot) => ({
				key,
				label: key,
				slot,
				values: buckets.map(() => 10),
				measure: measure("Value"),
			})),
		};
		const env = { width: 120, height: 200, measure: tableMeasure, locale: "en-US" };
		const scene = columnChart(table, { arrange: "grouped", naming: "none" }, env);
		const first = of(scene, "bar", "rect").find((bar) => bar.key === pairKey("s0", "2026-07-01"));
		const found =
			scene.hover === undefined || first === undefined
				? undefined
				: nearestStop(scene.hover, first.x + first.width / 2, first.y + first.height / 2);
		expect(found?.title).toBe("July 2026");
		expect(misfound(scene, table)).toEqual([]);
	});

	it("finds a bucket drawn in the column under the pointer, from one end of the column to the other", () => {
		fc.assert(
			fc.property(charts, ({ table, env, header, look }) => {
				const given = adding(table);
				const draw = (arrange: "stacked" | "grouped" | "share") =>
					columnChart(given, { ...columnLook({ ...header, ...look }), arrange }, env);
				expect(strayed(draw("stacked"), given)).toEqual([]);
				expect(strayed(draw("grouped"), given)).toEqual([]);
				expect(strayed(draw("share"), given)).toEqual([]);
			}),
		);
	});

	// Found by the law above on a fresh seed (seed 427176440), cut down to nine days from 9 March
	// 2025 with 13 March missing, eight series side by side in a picture 120 wide: 50,000 a day
	// each, and a loss of 1 on 14 March. A day's own column would be 6.56 wide, under a pixel a
	// series, so days share columns in twos, and 14 March is alone in its column, from 68.4 to
	// 86.7, with its own middle at 82.1. A loss of 1 on an axis to 50,000 is a thousandth of a
	// pixel, so its bar is kept half a pixel tall, down from the zero line: and the zero line is
	// that thousandth off the plot's bottom edge, at 57, so the bar hangs under the plot. The law
	// pointed at the bar's middle, at 57.25, where no band is lit in any chart, and the nearest
	// middle was 12 March's at 63.9, a day of the column before. The chart was right and the law
	// was not: on the plot's edge, where the bar begins, the pointer is in the column and finds
	// its day.
	it("finds a day from a bar that hangs under the plot, on the plot's edge", () => {
		const all = timeBuckets("2025-03-09", { grain: "day", count: 9 });
		const buckets = all.buckets.filter((bucket) => bucket.label !== "2025-03-13");
		const table = {
			x: { ...all, buckets },
			series: Array.from({ length: 8 }, (_one, slot) => ({
				key: `s${String(slot)}`,
				label: `s${String(slot)}`,
				slot,
				values: buckets.map((bucket) =>
					slot === 0 && bucket.label === "2025-03-14" ? -1 : 50_000,
				),
				measure: measure("Value"),
			})),
		};
		const env = { width: 120, height: 80, measure: tableMeasure, locale: "en-US" };
		const scene = columnChart(table, { arrange: "grouped", naming: "none" }, env);
		const edge = scene.plot.y + scene.plot.height;
		const loss = of(scene, "bar", "rect").find((bar) => bar.key === pairKey("s0", "2025-03-14"));
		const found =
			scene.hover === undefined || loss === undefined
				? undefined
				: nearestStop(scene.hover, loss.x, edge);
		expect(loss === undefined ? undefined : loss.y + loss.height / 2).toBeGreaterThan(edge);
		expect(found?.key).toBe("2025-03-14");
		expect(strayed(scene, table)).toEqual([]);
	});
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
