import { describe, expect, it } from "vitest";
import {
	barChart,
	type ChartInputError,
	gridChart,
	lineChart,
	measure,
	timeBuckets,
} from "../src/index";
import { env, first, table } from "./helpers";

const given = table([[1, 2, 3]]);
const series = first(given.series);
const amount = measure("Count");
// Vitest types its asymmetric matcher as any; toThrow reads the exception name and field.
const invalid = (field: string): Pick<ChartInputError, "field" | "name"> =>
	expect.objectContaining({ name: "ChartInputError", field }) as Pick<
		ChartInputError,
		"field" | "name"
	>;

describe("standalone chart input", () => {
	it("identifies values past the last time bucket", () => {
		const extra = { ...series, values: [1, 2, 3, 4] };
		expect(() => lineChart({ ...given, series: [extra] }, {}, env)).toThrow(
			invalid("series[0].values"),
		);
	});
	it("identifies a reversed time axis before producing a summary", () => {
		const x = { ...given.x, buckets: given.x.buckets.toReversed() };
		expect(() => lineChart({ ...given, x }, {}, env)).toThrow(invalid("x.buckets[1]"));
	});
	it("identifies a string from a database driver passed as a bar value", () => {
		const rows = [{ label: "First", value: "3" }];
		// @ts-expect-error JavaScript callers can pass a database string without converting it.
		expect(() => barChart(rows, { measure: amount }, env)).toThrow(invalid("rows[0].value"));
	});
	it("identifies a time grid with a missing column at wide and narrow sizes", () => {
		const data = { rows: [{ label: "A" }], columns: [{ label: "day" }], values: [[3]] };
		for (const width of [2, 800])
			expect(() => gridChart(data, { time: given.x, measure: amount }, { ...env, width })).toThrow(
				invalid("columns"),
			);
	});
	it("identifies an unknown grain in a request for time buckets", () => {
		// @ts-expect-error The runtime entry point checks JavaScript too.
		expect(() => timeBuckets("2026-01-01", { count: 2, grain: "daily" })).toThrow(invalid("grain"));
	});
});
