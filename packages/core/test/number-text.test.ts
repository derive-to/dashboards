import { describe, expect, it, vi } from "vitest";
import { durationUnits, numberWriters } from "../src/index";

// Hand-worked cases of the one writer of numbers (`src/format/`), beside its laws in
// `laws/numbers.laws.test.ts`: the figures a person reads for percents, durations, tiny values,
// exponents, exact digits and ticks.

const en = numberWriters()("en-US");

describe("a number as text", () => {
	it("reads a percent calc in percent points, exact digits without a float", () => {
		const percent = { format: "percent" as const };
		expect(en.text({ v: "42.857143" }, percent)).toBe("43%");
		expect(en.text({ v: "100.000000" }, percent)).toBe("100%");
		expect(en.text(12.5, percent)).toBe("13%");
		const change = { ...percent, signed: true as const };
		expect(en.text({ v: "3.170000" }, change)).toBe("+3.2%");
		expect(en.text({ v: "-8.420000" }, change)).toBe("−8.4%");
	});

	it("keeps a change's direction and a non-zero value under the places a person asked for", () => {
		expect(en.text(0.3, { places: 0, signed: true })).toBe("+0");
		expect(en.text(-0.04, { places: 1, signed: true })).toBe("−0.0");
		expect(en.text(0.4, { places: 0 })).toBe("0.4");
		expect(en.text({ v: "0.004" }, { places: 1 })).toBe("0.004");
		// Read in decimal: a float would round this up to 0.5, then to nothing.
		expect(en.text({ v: "0.4999999999999999999" }, { places: 0 })).not.toBe("0");
		expect(en.text({ v: "0.5000000000000000001" }, { places: 0 })).toBe("1");
		const share = { format: "percent" as const, fraction: true as const, places: 0 };
		expect(en.text({ v: "0.004999999999999999999" }, share)).not.toBe("0%");
		expect(en.text(12.34, { places: -1 })).toBe("12");
		expect(en.text(12.34, { places: Number.NaN })).toBe("12");
		// An axis steps in its own unit, whatever unit a value is written in.
		expect(en.tick(1800, { format: "duration", durationUnit: "day" })).toBe("30 min");
	});

	it("writes to the places a person asked for, and a duration in the unit they picked", () => {
		expect(en.text(1234.5, { places: 0 })).toBe("1,235");
		expect(en.text(3, { places: 2 })).toBe("3.00");
		expect(en.text({ v: "12.3456" }, { places: 1, unit: "USD" })).toBe("$12.3");
		expect(en.text(0.4567, { format: "percent", fraction: true, places: 1 })).toBe("45.7%");
		const duration = { format: "duration" as const };
		expect(en.text(5400, { ...duration, durationUnit: "minute" })).toBe("90 min");
		expect(en.text(5400, { ...duration, durationUnit: "hour", places: 2 })).toBe("1.50 hr");
	});

	it("writes a change with its sign whatever it is a change of: a number, an amount, a time", () => {
		// A calc that reads the period before is a change (`signed`): which way it went is half of
		// what it says. It was said only of a percent; a change in points read "2.32".
		const change = { signed: true as const };
		expect(en.text(2.32, change)).toBe("+2.32");
		expect(en.text(-0.72, change)).toBe("−0.72");
		expect(en.text(0, change)).toBe("0");
		expect(en.text({ v: "462" }, change)).toBe("+462");
		expect(en.text({ v: "-2.25" }, change)).toBe("−2.25");
		expect(en.text({ v: "340.03" }, { ...change, unit: "USD" })).toBe("+$340.03");
		expect(en.text(1250.5, { ...change, unit: "USD" })).toBe("+$1,250.50");
		expect(en.text(90, { ...change, format: "duration" })).toBe("+1.5 min");
		// What is no change has no plus.
		expect(en.text(2.32)).toBe("2.32");
	});

	it("writes a change too small for its places as those places hold it, with the way it went", () => {
		// A column of changes in points read +0.47, +0.40, −0.55, then −0.0036: by its first
		// figures the smallest change was the longest number in its column.
		const change = { signed: true as const };
		expect(en.text(-0.0036, change)).toBe("−0.00");
		expect(en.text(0.004, change)).toBe("+0.00");
		expect(en.text({ v: "-0.0036" }, change)).toBe("−0.00");
		expect(en.text({ v: "0.001" }, { ...change, unit: "USD" })).toBe("+$0.00");
		expect(en.text(0.004, { ...change, unit: "USD" })).toBe("+$0.00");
		// A change its places hold is written as it was, and no change at all has no sign.
		expect(en.text(-0.05, change)).toBe("−0.05");
		expect(en.text(0, change)).toBe("0");
		// What is no change keeps its first figures: nothing that is not zero reads as zero.
		expect(en.text(-0.0036)).toBe("−0.0036");
	});

	it("keeps the sign of a change too large for the number writer, whose own digits are written", () => {
		// A numeric of 401 digits is a valid amount. Past what Intl holds its digits are the truth,
		// and they were written bare: a rise with no plus, a fall with a hyphen for its minus.
		const huge = `1${"0".repeat(400)}`;
		const change = { signed: true as const };
		expect(en.text({ v: huge }, change)).toBe(`+${huge}`);
		expect(en.text({ v: `-${huge}` }, change)).toBe(`−${huge}`);
		expect(en.text({ v: `-${huge}` })).toBe(`−${huge}`);
		expect(en.text({ v: huge })).toBe(huge);
	});

	it("reads a currency's places once a writer: a table asks them of every cell", () => {
		const fresh = numberWriters()("en-US");
		const read = vi.spyOn(Intl.NumberFormat.prototype, "resolvedOptions");
		expect([fresh.places("USD"), fresh.places("USD"), fresh.places("KWD")]).toEqual([2, 2, 3]);
		expect(fresh.places("KWD")).toBe(3);
		expect(read).toHaveBeenCalledTimes(2);
		read.mockRestore();
	});

	it("writes a tick of a change with its sign too, as the change itself is written", () => {
		const change = { signed: true as const };
		expect([-2, 0, 2.32].map((tick) => en.tick(tick, change))).toEqual(["−2", "0", "+2.32"]);
		expect(en.tick(1250, { ...change, unit: "USD" })).toBe("+$1.25K");
		expect(en.tick(12.5, { ...change, format: "percent" })).toBe("+12.5%");
		expect(en.tick(90, { ...change, format: "duration" })).toBe("+1.5 min");
		// What is no change has no plus.
		expect(en.tick(2.32)).toBe("2.32");
	});

	it("reads a percent fraction whole from 10%, one decimal below it", () => {
		const rate = { format: "percent" as const, fraction: true as const };
		expect(en.text({ v: "0.666667" }, rate)).toBe("67%");
		expect(en.text({ v: "0.045" }, rate)).toBe("4.5%");
		expect(en.text({ v: "0" }, rate)).toBe("0%");
	});

	it("reads a duration calc in seconds, in the largest unit at one or more", () => {
		const duration = { format: "duration" as const };
		expect(en.text({ v: "45" }, duration)).toBe("45 sec");
		expect(en.text({ v: "90" }, duration)).toBe("1.5 min");
		expect(en.text({ v: "7200" }, duration)).toBe("2 hr");
	});

	it("reads a duration in the unit of the value it is written beside, and an elapsed's microseconds as seconds", () => {
		const duration = { format: "duration" as const };
		const days = (n: number) => n * 86_400;
		// A change beside its value: "+0.8 days from 4 days", never "+19.2 hr".
		expect(en.text(days(0.8), { ...duration, beside: days(4.8) })).toBe("0.8 days");
		expect(en.tick(days(2), { ...duration, beside: days(14) })).toBe("2 days");
		expect(en.tick(0, { ...duration, beside: 3600 })).toBe("0 hr");
		const elapsed = { ...duration, unit: "microsecond" };
		expect(en.text(90_000_000, elapsed)).toBe("1.5 min");
		expect(en.text({ v: "7200000000" }, elapsed)).toBe("2 hr");
		expect(durationUnits(elapsed)).toEqual([86_400e6, 3600e6, 60e6, 1e6]);
		expect(durationUnits(duration)).toEqual([86_400, 3600, 60, 1]);
		expect(durationUnits({})).toBeUndefined();
	});

	it("never writes a number that is not zero as zero: one too small for its places keeps its first two figures", () => {
		expect(en.text(0.0004)).toBe("0.0004");
		expect(en.text(-0.00123)).toBe("−0.0012");
		expect([0.0049, 0.0051, 0.006].map((v) => en.text(v))).toEqual(["0.0049", "0.0051", "0.006"]);
		expect(en.text({ v: "0.0004" })).toBe("0.0004");
		expect(en.text(0.02, { format: "percent" })).toBe("0.02%");
		expect(en.text(0.0002, { format: "percent", fraction: true })).toBe("0.02%");
		expect(en.text(0.004, { format: "duration" })).toBe("0.004 sec");
	});

	it("writes a number under a millionth by its first figures and its power of ten, never as a row of zeros", () => {
		// What is left of 0.1 + 0.2 - 0.3 in floats.
		expect(en.text(5.551115123125783e-17)).toBe("5.6E−17");
		expect(en.text(-2.5e-9)).toBe("−2.5E−9");
		// The smallest float, by the digits JavaScript writes it in.
		expect(en.text(5e-324)).toBe("5E−324");
		expect(en.text(5e-9, { unit: "USD" })).toBe("$5E−9");
		expect(en.text({ v: "0.000000000012" })).toBe("1.2E−11");
		expect(en.text(5e-324, { format: "percent" })).toBe("5E−324%");
		expect(en.text(2e-10, { format: "percent", fraction: true })).toBe("2E−8%");
		expect(en.text(1e-6)).toBe("0.000001");
	});

	it("never takes an exact amount for zero because a float is too coarse to hold it", () => {
		const tiny = { v: `0.${"0".repeat(399)}1` };
		expect(en.text(tiny)).toBe("1E−400");
		expect(en.text(tiny, { unit: "USD" })).toBe("$1E−400");
		expect(en.text(tiny, { format: "percent" })).toBe("1E−400%");
		expect(en.text({ v: "0.000" })).toBe("0");
	});

	it("writes zero, and a number its places hold, as before; one they would move by more than a tenth keeps its figures", () => {
		expect(en.text(0)).toBe("0");
		expect(en.text(0.005)).toBe("0.005");
		expect(en.text(0.05)).toBe("0.05");
		expect(en.text(1234.567)).toBe("1,234.57");
		expect(en.text(0, { format: "percent" })).toBe("0%");
		expect(en.text(0.06, { format: "percent" })).toBe("0.06%");
		expect(en.text(0.5, { format: "percent" })).toBe("0.5%");
		expect(en.text(0, { unit: "USD" })).toBe("$0");
	});

	it("writes an exact amount with no unit without .00 when whole, and with the places it needs, up to two, when not", () => {
		expect(en.text({ v: "1168000.00" })).toBe("1,168,000");
		// As a float of it reads: 92.5, never 92.50 beside 157 in the same column.
		expect(en.text({ v: "92.50" })).toBe("92.5");
		expect(en.text({ v: "92.57" })).toBe("92.57");
	});

	it("writes an exact amount past what a float or a number format holds as its own digits", () => {
		const huge = `1${"0".repeat(310)}`;
		expect(en.text({ v: huge })).toBe(huge);
		expect(en.text({ v: "12345678901234567.89" }, { unit: "USD" })).toBe(
			"$12,345,678,901,234,567.89",
		);
	});

	it("writes money only for a currency: a unit of three capitals that is no currency (RPM, SKU) is no money", () => {
		for (const unit of ["RPM", "SKU", "KWH"]) {
			expect(en.text(1234.5, { unit })).toBe(en.text(1234.5));
			expect(en.tick(1234.5, { unit })).toBe(en.tick(1234.5));
		}
		expect(en.text(1234.5, { unit: "EUR" })).toBe("€1,234.50");
	});
});

describe("a number as a tick", () => {
	it("is written in three figures, so the round steps of an axis read as they are and no two alike", () => {
		const ticks = [0, 0.025, 0.05, 0.075, 0.1, 0.125, 0.25, 0.75, 1.25, 12.5, 1250, 45_800];
		expect(ticks.map((tick) => en.tick(tick))).toEqual([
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
		expect(en.tick(0.0002)).toBe("0.0002");
		expect(en.tick(2.5e-9)).toBe("2.5E−9");
		expect(en.tick(1250, { unit: "USD" })).toBe("$1.25K");
	});

	it("is written for a percent and a duration the same way: 12.5%, 0.02%, 1.25 min", () => {
		const points = { format: "percent" as const };
		expect([12.5, 0.02, 0, 100].map((tick) => en.tick(tick, points))).toEqual([
			"12.5%",
			"0.02%",
			"0%",
			"100%",
		]);
		expect(en.tick(0.125, { ...points, fraction: true })).toBe("12.5%");
		expect([0.5, 1].map((tick) => en.tick(tick, { ...points, fraction: true }))).toEqual([
			"50%",
			"100%",
		]);
		expect(en.tick(42.5, points)).toBe("42.5%");
		expect(en.tick(5e-324, points)).toBe("5E−324%");
		const wait = { format: "duration" as const };
		expect([75, 0.25, 7200].map((tick) => en.tick(tick, wait))).toEqual([
			"1.25 min",
			"0.25 sec",
			"2 hr",
		]);
	});

	it("reads as its cell does, so a heatmap's cells read as its axis", () => {
		const cells = [0.003, 0.006, 0.009, 0.012];
		expect(cells.map((v) => en.text(v))).toEqual(cells.map((v) => en.tick(v)));
	});
});

describe("a value that is no finite number", () => {
	it("is written as the no-value text on every path, never NaN", () => {
		const shapes = [
			{},
			{ format: "percent" as const },
			{ format: "percent" as const, fraction: true as const },
			{ format: "duration" as const },
			{ unit: "USD" },
		];
		const values = [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY];
		const texts = [...values, { v: "abc" }, { v: "" }, { v: "12.5.3" }, { v: "NaN" }].flatMap((v) =>
			shapes.map((shape) => en.text(v, shape)),
		);
		const ticks = values.flatMap((v) => shapes.map((shape) => en.tick(v, shape)));
		expect(new Set([...texts, ...ticks])).toEqual(new Set(["–"]));
	});
});
