import { describe, expect, it } from "vitest";
import { ChartInputError, lineChart, measure, tableMeasure, timeBuckets } from "../src/index";

// A value whose conversion to text throws ({ toString: "" }) is refused at its path, not thrown.
describe("a hostile choice", () => {
	it("is refused with its path, not converted to text", () => {
		const x = timeBuckets("2026-01-01", { grain: "month", count: 2 });
		const table = {
			x: { ...x, grain: { toString: "" } },
			series: [{ key: "a", label: "A", measure: measure("A"), values: [1, 2] }],
		};
		const env = { width: 320, height: 160, measure: tableMeasure };
		expect(() => lineChart(table as never, {}, env)).toThrow(ChartInputError);
	});
});
