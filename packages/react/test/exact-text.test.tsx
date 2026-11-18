import { describe, expect, it } from "vitest";
import { compareExact, digitsOf, moved, plainOf, plainText } from "../src/renderers/exact";

// Decimal text in the browser: a point moved with every digit kept, a float written out in
// full, and two amounts compared by their digits. Each case is worked by hand.

describe("a decimal's point, moved", () => {
	it("moves right, keeping every digit and dropping only leading zeros", () => {
		expect(moved("0.425", 2)).toBe("42.5");
		expect(moved("0.07", 2)).toBe("7");
		expect(moved("5", 2)).toBe("500");
		expect(moved("-0.005", 2)).toBe("-0.5");
		expect(moved("1.50", 2)).toBe("150");
		expect(moved("0.0000001", 2)).toBe("0.00001");
		expect(moved("12.3456", 2)).toBe("1234.56");
	});

	it("moves left, filling with zeros", () => {
		expect(moved("1", -7)).toBe("0.0000001");
		expect(moved("1.5", -7)).toBe("0.00000015");
		expect(moved("123.4", -1)).toBe("12.34");
		expect(moved("-5", -3)).toBe("-0.005");
	});

	it("gives zero no sign", () => {
		expect(moved("-0.00", 2)).toBe("0");
		expect(moved("0", -2)).toBe("0.00");
	});
});

describe("a float as plain decimal text", () => {
	it("writes out an exponent, whichever way it points", () => {
		expect(plainOf(1e-7)).toBe("0.0000001");
		expect(plainOf(1.5e-7)).toBe("0.00000015");
		expect(plainOf(-2.5e-9)).toBe("-0.0000000025");
		expect(plainOf(1e21)).toBe("1000000000000000000000");
		expect(plainOf(1.25e22)).toBe("12500000000000000000000");
	});

	it("leaves a number already plain as it is", () => {
		expect(plainOf(0)).toBe("0");
		expect(plainOf(42.5)).toBe("42.5");
		expect(plainOf(-0.07)).toBe("-0.07");
		expect(plainOf(9007199254740992)).toBe("9007199254740992");
	});

	it("names the smallest float by its one digit, 324 places down", () => {
		expect(plainOf(5e-324)).toBe(`0.${"0".repeat(323)}5`);
	});
});

describe("decimal text as a plain decimal", () => {
	it("is itself, or has its exponent written out, whichever case and sign the exponent has", () => {
		expect(plainText("12.50")).toBe("12.50");
		expect(plainText("1e-5")).toBe("0.00001");
		expect(plainText("2.5E3")).toBe("2500");
		expect(plainText("-4e+2")).toBe("-400");
	});

	it("is nothing for a text that is no number, or a power of ten past four hundred", () => {
		expect(plainText("=1+1")).toBeUndefined();
		expect(plainText("1e")).toBeUndefined();
		expect(plainText("Infinity")).toBeUndefined();
		expect(plainText("1e999999999")).toBeUndefined();
	});
});

describe("a cell's digits", () => {
	it("are an exact cell's own, a float's as written, and none for what is not a finite number", () => {
		expect(digitsOf({ t: "decimal", v: "12.50" })).toBe("12.50");
		expect(digitsOf(0.1)).toBe("0.1");
		expect(digitsOf(2 ** 53)).toBe("9007199254740992");
		expect(digitsOf(Number.NaN)).toBeUndefined();
		expect(digitsOf("text")).toBeUndefined();
		expect(digitsOf(null)).toBeUndefined();
	});

	it("compare a float with the exact amount one above it", () => {
		expect(compareExact(plainOf(2 ** 53), "9007199254740993")).toBe(-1);
	});
});
