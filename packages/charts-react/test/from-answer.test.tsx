import { OTHER_KEY, toSeries } from "@derive-to/dashboards-react";
import { describe, expect, it } from "vitest";
import { barRowsOf, grainOf, measureOf, timeTableOf } from "../src/index";
import { byStatus, tileProps, tokyoDaily, weekly, weeklyByStatus } from "./answers";

const format = tileProps(weekly, "line");

/** The time table of an answer, with the widget's own colours. */
const tableOf = (of: typeof weekly, colors?: Record<string, string>) =>
	timeTableOf(toSeries(of, format), {
		format,
		grain: grainOf(of.columns),
		...(colors === undefined ? {} : { colors }),
	})?.table;

/** Each series of a table as its key, slot, Other mark, colour and values. */
const seriesOf = (table: ReturnType<typeof tableOf>) =>
	table?.series.map((s) => [s.key, s.slot, s.other, s.color, s.values]);

/** A drawn answer's first series; a test answer always has one. */
function firstOf(drawn: ReturnType<typeof toSeries>) {
	const [first] = drawn.series;
	if (first === undefined) throw new Error("The answer draws no series.");
	return first;
}

describe("an answer over time", () => {
	it("becomes buckets with their instants, the one still running partial", () => {
		const table = tableOf(weekly);
		expect(table?.x.grain).toBe("week");
		expect(table?.x.buckets).toEqual([
			{ label: "2026-11-09", from: Date.UTC(2026, 10, 9), to: Date.UTC(2026, 10, 16) },
			{
				label: "2026-11-16",
				from: Date.UTC(2026, 10, 16),
				to: Date.UTC(2026, 10, 23),
				partial: "end",
			},
		]);
		expect(seriesOf(table)).toEqual([["m1", 0, undefined, undefined, [12, 5]]]);
	});

	it("keeps each split series' slot, marks Other, and takes the widget's own colour", () => {
		const table = tableOf(weeklyByStatus, { open: "#0a0" });
		expect(seriesOf(table)).toEqual([
			['s"open"', 0, undefined, "#0a0", [7, 3]],
			[OTHER_KEY, undefined, true, undefined, [2, 1]],
		]);
	});

	it("is not a time table when the x axis is a category", () => {
		expect(tableOf(byStatus)).toBeUndefined();
	});

	it("names its hours in the answer's own zone", () => {
		const timed = timeTableOf(toSeries(tokyoDaily, format), {
			format,
			grain: "hour",
			zone: tokyoDaily.receipt.calendar.timezone,
		});
		expect(timed?.table.x.zone).toBe("Asia/Tokyo");
	});
});

describe("a measure from its column", () => {
	const column = { id: "m1", role: "measure" as const, label: "Rate", type: "float" as const };

	it("reads counts whole, and rates as never added up", () => {
		expect(measureOf({ ...column, type: "int" }, format).whole).toBe(true);
		expect(measureOf({ ...column, format: "percent" }, format).additive).toBe(false);
		expect(measureOf(column, format).additive).toBeUndefined();
	});

	it("says its values as the dashboards' cells and ticks do", () => {
		const money = measureOf({ ...column, unit: "USD" }, format);
		expect([money.text(1234.5), money.tick(1_200_000)]).toEqual(["$1,234.50", "$1.2M"]);
	});
});

describe("an answer by category", () => {
	it("becomes ranked bars, largest first, no value after, Other last, each with its point", () => {
		const drawn = toSeries(byStatus, format);
		const rows = barRowsOf(byStatus, drawn, { series: [firstOf(drawn)] });
		expect(rows).toEqual([
			{ label: "done", value: 9, point: 1 },
			{ label: "open", value: 4, point: 0 },
			{ label: "blocked", value: null, point: 2 },
			{ label: "Other", value: 20, point: 3, other: true },
		]);
	});
});
