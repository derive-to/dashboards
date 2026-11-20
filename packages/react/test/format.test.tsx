import { describe, expect, it } from "vitest";
import { formatCell, formatHeadline, formatTick } from "../src/format";
import { ENGLISH } from "../src/messages";

const EN = { locale: "en-US" };

describe("formatCell", () => {
	it("reads a percent calc in percent points, exact digits without a float", () => {
		const percent = { type: "decimal" as const, format: "percent" as const };
		expect(formatCell({ t: "decimal", v: "42.857143" }, percent, EN)).toBe("43%");
		expect(formatCell({ t: "decimal", v: "100.000000" }, percent, EN)).toBe("100%");
		expect(formatCell(12.5, { type: "float", format: "percent" }, EN)).toBe("13%");
		const change = { ...percent, signed: true as const };
		expect(formatCell({ t: "decimal", v: "3.170000" }, change, EN)).toBe("+3.2%");
		expect(formatCell({ t: "decimal", v: "-8.420000" }, change, EN)).toBe("-8.4%");
	});

	it("reads a duration calc in seconds, in the largest unit at one or more", () => {
		const duration = { type: "decimal" as const, format: "duration" as const };
		expect(formatCell({ t: "int", v: "45" }, duration, EN)).toBe("45 sec");
		expect(formatCell({ t: "int", v: "90" }, duration, EN)).toBe("1.5 min");
		expect(formatCell({ t: "int", v: "7200" }, duration, EN)).toBe("2 hr");
	});

	it("never writes a number that is not zero as zero: one too small for its places keeps its first two figures", () => {
		const float = { type: "float" as const };
		expect(formatCell(0.0004, float, EN)).toBe("0.0004");
		expect(formatCell(-0.00123, float, EN)).toBe("-0.0012");
		expect(formatCell(0.004, { ...float, unit: "USD" }, EN)).toBe("$0.004");
		expect(formatCell({ t: "decimal", v: "0.0004" }, { type: "decimal" }, EN)).toBe("0.0004");
		expect(formatCell(0.02, { ...float, format: "percent" }, EN)).toBe("0.02%");
		expect(formatCell(0.0002, { ...float, format: "percent", fraction: true }, EN)).toBe("0.02%");
		expect(formatCell(0.004, { ...float, format: "duration" }, EN)).toBe("0.004 sec");
	});

	it("writes a number under a millionth by its first figures and its power of ten, never as a row of zeros", () => {
		const float = { type: "float" as const };
		// What is left of 0.1 + 0.2 - 0.3 in floats.
		expect(formatCell(5.551115123125783e-17, float, EN)).toBe("5.6E-17");
		expect(formatCell(-2.5e-9, float, EN)).toBe("-2.5E-9");
		// The smallest float, by the digits JavaScript writes it in.
		expect(formatCell(5e-324, float, EN)).toBe("5E-324");
		expect(formatCell(5e-9, { ...float, unit: "USD" }, EN)).toBe("$5E-9");
		expect(formatCell({ t: "decimal", v: "0.000000000012" }, { type: "decimal" }, EN)).toBe(
			"1.2E-11",
		);
		expect(formatCell(5e-324, { ...float, format: "percent" }, EN)).toBe("5E-324%");
		expect(formatCell(2e-10, { ...float, format: "percent", fraction: true }, EN)).toBe("2E-8%");
		expect(formatCell(1e-6, float, EN)).toBe("0.000001");
	});

	it("writes a tick in three figures, so the round steps of an axis read as they are and no two alike", () => {
		const float = { id: "m1", role: "measure" as const, label: "Rate", type: "float" as const };
		const ticks = [0, 0.025, 0.05, 0.075, 0.1, 0.125, 0.25, 0.75, 1.25, 12.5, 1250, 45_800];
		expect(ticks.map((tick) => formatTick(tick, float, "en-US"))).toEqual([
			"0",
			"0.025",
			"0.05",
			"0.075",
			"0.1",
			"0.125",
			"0.25",
			"0.75",
			"1.25",
			"12.5",
			"1.25K",
			"45.8K",
		]);
		expect(formatTick(0.0002, float, "en-US")).toBe("0.0002");
		expect(formatTick(2.5e-9, float, "en-US")).toBe("2.5E-9");
		expect(formatTick(1250, { ...float, unit: "USD" }, "en-US")).toBe("$1.25K");
	});

	it("writes a percent tick and a duration tick the same way: 12.5%, 0.02%, 1.25 min", () => {
		const rate = { id: "c1", role: "calc" as const, label: "Rate", type: "float" as const };
		const points = { ...rate, format: "percent" as const };
		expect([12.5, 0.02, 0, 100].map((tick) => formatTick(tick, points, "en-US"))).toEqual([
			"12.5%",
			"0.02%",
			"0%",
			"100%",
		]);
		expect(formatTick(0.125, { ...points, fraction: true }, "en-US")).toBe("12.5%");
		expect(formatTick(5e-324, points, "en-US")).toBe("5E-324%");
		const wait = { ...rate, format: "duration" as const };
		expect([75, 0.25, 7200].map((tick) => formatTick(tick, wait, "en-US"))).toEqual([
			"1.25 min",
			"0.25 sec",
			"2 hr",
		]);
	});

	it("never takes an exact amount for zero because a float is too coarse to hold it", () => {
		const tiny = { t: "decimal" as const, v: `0.${"0".repeat(399)}1` };
		expect(formatCell(tiny, { type: "decimal" }, EN)).toBe("1E-400");
		expect(formatCell(tiny, { type: "decimal", unit: "USD" }, EN)).toBe("$1E-400");
		expect(formatCell(tiny, { type: "decimal", format: "percent" }, EN)).toBe("1E-400%");
		expect(formatCell({ t: "decimal", v: "0.000" }, { type: "decimal" }, EN)).toBe("0");
	});

	it("writes zero, and a number its places hold, as before", () => {
		const float = { type: "float" as const };
		expect(formatCell(0, float, EN)).toBe("0");
		expect(formatCell(0.005, float, EN)).toBe("0.01");
		expect(formatCell(1234.567, float, EN)).toBe("1,234.57");
		expect(formatCell(0, { ...float, format: "percent" }, EN)).toBe("0%");
		expect(formatCell(0.06, { ...float, format: "percent" }, EN)).toBe("0.1%");
		expect(formatCell(0, { ...float, unit: "USD" }, EN)).toBe("$0.00");
		expect(formatCell(12.5, { ...float, unit: "USD" }, EN)).toBe("$12.50");
	});

	it("writes an exact amount past what a number format holds as its own digits, never as infinite", () => {
		const huge = `1${"0".repeat(310)}`;
		expect(formatCell({ t: "decimal", v: huge }, { type: "decimal" }, EN)).toBe(huge);
	});

	it("names a mark and a missing number in the viewer's words, English by default", () => {
		expect(formatCell({ mark: "other" })).toBe("Other");
		expect(formatCell({ mark: "all" })).toBe("Total");
		expect(formatCell(null)).toBe("–");
		const messages = { ...ENGLISH, other: "Autres", total: "Total général", noValue: "n/a" };
		expect(formatCell({ mark: "other" }, undefined, { messages })).toBe("Autres");
		expect(formatCell({ mark: "all" }, undefined, { messages })).toBe("Total général");
		expect(formatCell(null, undefined, { messages })).toBe("n/a");
	});
});

describe("a headline", () => {
	const usd = { type: "decimal" as const, unit: "USD" };
	const decimal = (v: string) => ({ t: "decimal" as const, v });

	it.each([
		["a large amount in whole units", decimal("1487340.03"), usd, "$1,487,340"],
		["rounded, not cut", decimal("1487340.50"), usd, "$1,487,341"],
		["from a thousand", decimal("1000.49"), usd, "$1,000"],
		["from the least amount two places write as a thousand", decimal("999.995"), usd, "$1,000"],
		[
			"an exact amount a float would round across that line",
			decimal("999.99999999999999999999"),
			usd,
			"$1,000",
		],
		[
			"a calc's amount, which says its format",
			decimal("1487340.03"),
			{ ...usd, format: "currency" as const },
			"$1,487,340",
		],
		[
			"a calc's plain number, which says its format",
			decimal("16685.25"),
			{ type: "decimal" as const, format: "number" as const },
			"16,685",
		],
		["a negative amount by its size", decimal("-2500.75"), usd, "-$2,501"],
		["a small amount with its cents", decimal("205.35"), usd, "$205.35"],
		["just under a thousand with its cents", decimal("999.99"), usd, "$999.99"],
		["the most that two places write under a thousand", decimal("999.994"), usd, "$999.99"],
		["a large plain number whole", decimal("16685.25"), { type: "decimal" as const }, "16,685"],
		["a float amount whole", 1487340.03, { type: "float" as const, unit: "USD" }, "$1,487,340"],
		[
			"an amount past a float's digits by its own",
			decimal("12345678901234567890.55"),
			usd,
			"$12,345,678,901,234,567,891",
		],
	])("writes %s", (_what, cell, column, text) => {
		expect(formatHeadline(cell, column, EN)).toBe(text);
	});

	it.each([
		["a percent", decimal("4250.5"), { type: "decimal" as const, format: "percent" as const }],
		[
			"a duration",
			{ t: "int" as const, v: "7200" },
			{ type: "decimal" as const, format: "duration" as const },
		],
		["a text", "1487340.03", { type: "string" as const }],
		["no value", null, usd],
		["a float that is not a number", Number.POSITIVE_INFINITY, { type: "float" as const }],
	])("writes %s as any cell is written", (_what, cell, column) => {
		expect(formatHeadline(cell, column, EN)).toBe(formatCell(cell, column, EN));
	});
});

describe("an axis tick", () => {
	const ratio = {
		id: "m1",
		role: "measure",
		member: "m1",
		label: "Win rate",
		type: "decimal",
		format: "percent",
		fraction: true,
	} as const;
	const points = {
		id: "c1",
		role: "calc",
		member: "c1",
		label: "Share",
		type: "decimal",
		format: "percent",
	} as const;
	it("reads a percent measure as a percent, fraction or points alike", () => {
		expect(formatTick(0.5, ratio, "en-US")).toBe("50%");
		expect(formatTick(1, ratio, "en-US")).toBe("100%");
		expect(formatTick(42.5, points, "en-US")).toBe("42.5%");
	});
	it("shows whole amounts without .00, and cents when there are some", () => {
		const money = {
			id: "m1",
			role: "measure",
			member: "m1",
			label: "Pipeline",
			type: "decimal",
		} as const;
		expect(formatCell({ t: "decimal", v: "1168000.00" }, money, EN)).toBe("1,168,000");
		expect(formatCell({ t: "decimal", v: "92.50" }, money, EN)).toBe("92.50");
	});
	it("shows whole percents from 10%, one decimal below it", () => {
		const rate = {
			id: "m1",
			role: "measure",
			member: "m1",
			label: "Rate",
			type: "decimal",
			format: "percent",
			fraction: true,
		} as const;
		expect(formatCell({ t: "decimal", v: "0.666667" }, rate, EN)).toBe("67%");
		expect(formatCell({ t: "decimal", v: "0.045" }, rate, EN)).toBe("4.5%");
		expect(formatCell({ t: "decimal", v: "0" }, rate, EN)).toBe("0%");
	});
	it("reads a duration in seconds in its largest whole unit", () => {
		const wait = {
			id: "m1",
			role: "measure",
			member: "m1",
			label: "Wait",
			type: "float",
			format: "duration",
		} as const;
		expect(formatTick(7200, wait, "en-US")).toBe("2 hr");
	});
});
