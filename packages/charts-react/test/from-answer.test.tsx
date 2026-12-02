import type { TileAnswer } from "@derive-to/dashboards-core";
import { ENGLISH, formatBucket, OTHER_KEY, toSeries } from "@derive-to/dashboards-react";
import { describe, expect, it } from "vitest";
import { barRowsOf, measureOf, timeTableOf } from "../src/from-answer";
import { answer, STATUS, TASKS, tileProps } from "./answer-parts";
import { byStatus, byStatusAndPriority, tokyoHourly, weekly, weeklyByStatus } from "./answers";

const format = tileProps(weekly, "line");

/** The time table of an answer, every series drawn, with the widget's own colours. */
function timedOf(of: TileAnswer, colors?: Record<string, string>) {
	const drawn = toSeries(of, format);
	return timeTableOf(drawn, {
		answer: of,
		format,
		series: drawn.series,
		zone: of.receipt.calendar.timezone,
		...(colors === undefined ? {} : { colors }),
	});
}

/** Each series of a table as its key, slot, Other mark, colour and values. */
const seriesRows = (of: TileAnswer, colors?: Record<string, string>) =>
	timedOf(of, colors)?.data.series.map((s) => [s.key, s.slot, s.other, s.color, s.values]);

/** The bars of an answer by category, its first series drawn. */
function barsOf(of: TileAnswer) {
	const drawn = toSeries(of, format);
	return barRowsOf(drawn, { answer: of, format, series: drawn.series.slice(0, 1) });
}

describe("an answer over time", () => {
	it("becomes buckets with their instants, the one still running partial", () => {
		const x = timedOf(weekly)?.data.x;
		expect(x?.grain).toBe("week");
		expect(x?.buckets).toEqual([
			{ label: "2026-11-09", from: Date.UTC(2026, 10, 9), to: Date.UTC(2026, 10, 16) },
			{
				label: "2026-11-16",
				from: Date.UTC(2026, 10, 16),
				to: Date.UTC(2026, 10, 23),
				partial: "end",
			},
		]);
		expect(seriesRows(weekly)).toEqual([["m1", 0, undefined, undefined, [12, 5]]]);
	});

	it("names each bucket as the dashboards do, and finds its point by its label", () => {
		const timed = timedOf(weekly);
		expect(timed?.data.x.titles).toEqual([
			ENGLISH.drillWeekOf(formatBucket("2026-11-09", "week", "en-US")),
			ENGLISH.drillWeekOf(formatBucket("2026-11-16", "week", "en-US")),
		]);
		expect(timed?.pointOf).toEqual(
			new Map([
				["2026-11-09", 0],
				["2026-11-16", 1],
			]),
		);
	});

	it("keeps each split series' slot, marks Other, and takes the widget's own colour", () => {
		expect(seriesRows(weeklyByStatus, { open: "#0a0" })).toEqual([
			['s"open"', 0, undefined, "#0a0", [7, 3]],
			[OTHER_KEY, undefined, true, undefined, [2, 1]],
		]);
	});

	it("is not a time table when the x axis is a category", () => {
		expect(timedOf(byStatus)).toBeUndefined();
	});

	it("carries the answer's zone, which the charts name an hour in", () => {
		expect(timedOf(tokyoHourly)?.data.x.zone).toBe("Asia/Tokyo");
	});
});

describe("a measure from its column", () => {
	const column = { id: "m1", role: "measure" as const, label: "Rate", type: "float" as const };

	it("reads counts whole, and a percent as a share", () => {
		const percent = measureOf({ ...column, format: "percent" }, format);
		expect(measureOf({ ...column, type: "int" }, format).whole).toBe(true);
		expect([percent.additive, percent.share]).toEqual([false, true]);
		expect(measureOf(column, format).share).toBeUndefined();
	});

	it("says which way is better only where the model does, so a chart judges nothing it was not told", () => {
		expect(measureOf({ ...column, better: "higher" }, format).better).toBe("up");
		expect(measureOf({ ...column, better: "lower" }, format).better).toBe("down");
		expect("better" in measureOf(column, format)).toBe(false);
	});

	it("says its values as the dashboards' cells and ticks do", () => {
		const money = measureOf({ ...column, unit: "USD" }, format);
		expect([money.text(1234.5), money.tick(1_200_000)]).toEqual(["$1,234.50", "$1.2M"]);
	});

	it("steps a duration's axis in its units, each tick in the unit it is given", () => {
		const day = 86_400e6;
		const elapsed = measureOf({ ...column, format: "duration", unit: "microsecond" }, format);
		expect(elapsed.units).toEqual([day, 3600e6, 60e6, 1e6]);
		expect([elapsed.tick(day / 2), elapsed.tick(day / 2, day)]).toEqual(["12 hr", "0.5 days"]);
		expect(measureOf(column, format).units).toBeUndefined();
	});
});

describe("an answer by category", () => {
	it("becomes bars in the answer's order, each keyed by its raw x cell, the order left to the chart", () => {
		const bars = barsOf(byStatus);
		expect(bars.data.map((row) => [row.key, row.label, row.value, row.other])).toEqual([
			['"open"', "open", 4, undefined],
			['"done"', "done", 9, undefined],
			['"blocked"', "blocked", null, undefined],
			['{"mark":"other"}', "Other", 20, true],
		]);
		expect([...bars.pointOf]).toEqual([
			['"open"', 0],
			['"done"', 1],
			['"blocked"', 2],
			['{"mark":"other"}', 3],
		]);
	});

	it("keeps a category's key, and its way back to its point, when a row before it is dropped", () => {
		const keyOf = (of: TileAnswer) => barsOf(of).data.find((row) => row.label === "done")?.key;
		const dropped = { ...byStatus, rows: byStatus.rows.slice(1) };
		expect([keyOf(byStatus), keyOf(dropped)]).toEqual(['"done"', '"done"']);
		expect(barsOf(dropped).pointOf.get('"done"')).toBe(0);
	});

	it("keys a split's bars by their x cell too", () => {
		expect(barsOf(byStatusAndPriority).data.map((row) => row.key)).toEqual([
			'"open"',
			'"done"',
			'"blocked"',
		]);
	});

	it("gives two rows that share an x cell keys of their own", () => {
		const twice = answer(
			[STATUS, TASKS],
			[
				["open", 1],
				["open", 2],
				[null, 3],
			],
		);
		const bars = barsOf(twice);
		expect(bars.data.map((row) => row.key)).toEqual(['"open"', '"open"#2', "null"]);
		expect([...bars.pointOf.values()]).toEqual([0, 1, 2]);
	});
});
