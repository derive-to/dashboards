import { Big } from "big.js";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { plainDecimal, plainDecimalText } from "../src/exact/text";
import {
	addDecimalTexts,
	alignedUnits,
	cellDigits,
	decimalPlaces,
	formatExact,
	movePoint,
	parseExact,
} from "../src/index";

// Exact values are written as decimal text, and read back, with whole numbers and text alone,
// so a browser that reads a cell needs no decimal library. The decimal library is the oracle:
// these laws hold the two forms to its own writing and reading of the same numbers.

/** The decimal library's own text for minor units at a scale. */
const byLibrary = (value: bigint, scale: number) =>
	new Big(value.toString()).div(new Big(10).pow(scale)).toFixed(scale);

/** The decimal library's own reading of a decimal text as minor units; none when it is not whole. */
function readByLibrary(text: string, scale: number): bigint | undefined {
	const units = new Big(text).times(new Big(10).pow(scale));
	return units.eq(units.round(0, 0)) ? BigInt(units.toFixed(0)) : undefined;
}

const scales = fc.integer({ min: 0, max: 12 });
const units = fc.bigInt({ min: -(10n ** 40n), max: 10n ** 40n });
/** Decimal text as a database prints it: a sign, digits with leading zeros or none, a fraction or none. */
const decimals = fc
	.tuple(
		fc.boolean(),
		fc.stringMatching(/^\d{1,30}$/u),
		fc.option(fc.stringMatching(/^\d{1,14}$/u), { nil: undefined }),
	)
	.map(
		([minus, whole, fraction]) =>
			`${minus ? "-" : ""}${whole}${fraction === undefined ? "" : `.${fraction}`}`,
	);

describe("an exact value as decimal text", () => {
	it("is written as the decimal library writes it, at every scale", () => {
		fc.assert(
			fc.property(units, scales, (value, scale) => {
				expect(formatExact(value, scale)).toBe(byLibrary(value, scale));
			}),
		);
	});

	it("is read as the decimal library reads it, and not at all where it has places past the scale", () => {
		fc.assert(
			fc.property(decimals, scales, (text, scale) => {
				expect(parseExact(text, scale)).toBe(readByLibrary(text, scale));
			}),
		);
	});
});

describe("decimal texts at one scale", () => {
	const lists = fc.array(decimals, { minLength: 1, maxLength: 8 });
	const finest = (texts: readonly string[]) => Math.max(...texts.map((one) => decimalPlaces(one)));

	it("are lined up at the finest scale among them, each the number the decimal library reads", () => {
		fc.assert(
			fc.property(lists, (texts) => {
				const scale = finest(texts);
				expect(alignedUnits(texts)).toEqual({
					units: texts.map((one) => readByLibrary(one, scale)),
					scale,
				});
			}),
		);
	});

	it("are added as the decimal library adds them, written at that scale", () => {
		fc.assert(
			fc.property(lists, (texts) => {
				const scale = finest(texts);
				const sum = texts.reduce((all, one) => all.plus(one), new Big(0));
				const minor = BigInt(sum.times(new Big(10).pow(scale)).toFixed(0));
				expect(addDecimalTexts(texts)).toBe(formatExact(minor, scale));
			}),
		);
	});

	it("are none for no texts, or for one that is not plain decimal text", () => {
		expect(addDecimalTexts([])).toBeUndefined();
		expect(addDecimalTexts(["1.5", "1e3"])).toBeUndefined();
		expect(alignedUnits(["2", "Infinity"])).toBeUndefined();
		expect(addDecimalTexts(["0.1", "0.2"])).toBe("0.3");
		expect(addDecimalTexts(["12345678901234567.89", "0.12"])).toBe("12345678901234568.01");
	});
});

// Decimal text worked by hand: a point moved with every digit kept, a float written out in
// full, and a cell's digits.

describe("a decimal's point, moved", () => {
	it("moves right, keeping every digit and dropping only leading zeros", () => {
		expect(movePoint("0.425", 2)).toBe("42.5");
		expect(movePoint("0.07", 2)).toBe("7");
		expect(movePoint("5", 2)).toBe("500");
		expect(movePoint("-0.005", 2)).toBe("-0.5");
		expect(movePoint("1.50", 2)).toBe("150");
		expect(movePoint("0.0000001", 2)).toBe("0.00001");
		expect(movePoint("12.3456", 2)).toBe("1234.56");
	});

	it("moves left, filling with zeros", () => {
		expect(movePoint("1", -7)).toBe("0.0000001");
		expect(movePoint("1.5", -7)).toBe("0.00000015");
		expect(movePoint("123.4", -1)).toBe("12.34");
		expect(movePoint("-5", -3)).toBe("-0.005");
	});

	it("gives zero no sign", () => {
		expect(movePoint("-0.00", 2)).toBe("0");
		expect(movePoint("0", -2)).toBe("0.00");
	});
});

describe("a float as plain decimal text", () => {
	it("writes out an exponent, whichever way it points", () => {
		expect(plainDecimal(1e-7)).toBe("0.0000001");
		expect(plainDecimal(1.5e-7)).toBe("0.00000015");
		expect(plainDecimal(-2.5e-9)).toBe("-0.0000000025");
		expect(plainDecimal(1e21)).toBe("1000000000000000000000");
		expect(plainDecimal(1.25e22)).toBe("12500000000000000000000");
	});

	it("leaves a number already plain as it is", () => {
		expect(plainDecimal(0)).toBe("0");
		expect(plainDecimal(42.5)).toBe("42.5");
		expect(plainDecimal(-0.07)).toBe("-0.07");
		expect(plainDecimal(9007199254740992)).toBe("9007199254740992");
	});

	it("names the smallest float by its one digit, 324 places down", () => {
		expect(plainDecimal(5e-324)).toBe(`0.${"0".repeat(323)}5`);
	});
});

describe("decimal text as a plain decimal", () => {
	it("is itself, or has its exponent written out, whichever case and sign the exponent has", () => {
		expect(plainDecimalText("12.50")).toBe("12.50");
		expect(plainDecimalText("1e-5")).toBe("0.00001");
		expect(plainDecimalText("2.5E3")).toBe("2500");
		expect(plainDecimalText("-4e+2")).toBe("-400");
	});

	it("is nothing for a text that is no number, or a power of ten past four hundred", () => {
		expect(plainDecimalText("=1+1")).toBeUndefined();
		expect(plainDecimalText("1e")).toBeUndefined();
		expect(plainDecimalText("Infinity")).toBeUndefined();
		expect(plainDecimalText("1e999999999")).toBeUndefined();
	});
});

describe("a cell's digits", () => {
	it("are an exact cell's own, a float's as written, and none for what is not a finite number", () => {
		expect(cellDigits({ t: "decimal", v: "12.50" })).toBe("12.50");
		expect(cellDigits(0.1)).toBe("0.1");
		expect(cellDigits(2 ** 53)).toBe("9007199254740992");
		expect(cellDigits(Number.NaN)).toBeUndefined();
		expect(cellDigits("text")).toBeUndefined();
		expect(cellDigits(null)).toBeUndefined();
	});

	it("are a number's sent as text, trimmed, and an exponent written out; none for a mark or a yes", () => {
		expect(cellDigits(" 12.5 ")).toBe("12.5");
		expect(cellDigits({ t: "decimal", v: "1e-7" })).toBe("0.0000001");
		expect(cellDigits({ mark: "other" })).toBeUndefined();
		expect(cellDigits(true)).toBeUndefined();
	});
});
