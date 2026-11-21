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
	it("identifies a value that is not finite and a series shorter than its buckets", () => {
		const rows = [{ label: "a", value: Number.POSITIVE_INFINITY }];
		expect(() => barChart(rows, { measure: amount }, env)).toThrow(invalid("rows[0].value"));
		const short = { ...series, values: [1, 2] };
		expect(() => lineChart({ ...given, series: [short] }, {}, env)).toThrow(
			invalid("series[0].values"),
		);
	});
	it("writes a currency code in any case and identifies one that is not a currency", () => {
		expect(measure("M", { currency: "usd" }).text(1234.5)).toBe("$1,234.50");
		for (const currency of ["DOLLARS", "US", "$", "XQQ"])
			expect(() => measure("M", { currency })).toThrow(invalid("currency"));
	});
	it("identifies a locale that is not one", () => {
		expect(() => measure("M", { locale: "xx-INVALID-zz" })).toThrow(invalid("locale"));
	});
	it("places a host's own dated rows in their buckets", () => {
		const rows = [
			{ month: "2026-02-01", signups: 455 },
			{ month: new Date(Date.UTC(2026, 0, 1)), signups: 412 },
		];
		const how = { grain: "month", count: 3 } as const;
		const made = timeBuckets("2026-01-01", {
			...how,
			rows,
			at: "month",
			series: { signups: amount },
		});
		expect(made.x).toEqual(timeBuckets("2026-01-01", how));
		expect(made.series).toEqual([
			{ key: "signups", label: "Count", measure: amount, values: [412, 455, null] },
		]);
		const outside = [{ month: "2027-01-01", signups: 1 }];
		const twice = [...rows, { month: "2026-01-15", signups: 1 }];
		for (const [sent, field] of [
			[outside, "rows[0].month"],
			[twice, "rows[2].month"],
		] as const)
			expect(() =>
				timeBuckets("2026-01-01", {
					...how,
					rows: sent,
					at: "month",
					series: { signups: amount },
				}),
			).toThrow(invalid(field));
	});
});
