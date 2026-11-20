import { describe, expect, it } from "vitest";
import { measure } from "../src/index";

// One case for each rule of how a number is written: a true minus sign, never a minus on zero,
// a value that is not zero never written as zero, and money in full with its cents only when it
// has any. Every rule is core's one writer's (`core/laws/numbers.ts` holds them all).

const percent = measure("Change", { percent: true });
const money = measure("Revenue", { currency: "USD" });

describe("a number written by a measure", () => {
	it.each([
		["a percent", percent.text(-0.25), "−25%"],
		["a percent, short", percent.tick(-0.25), "−25%"],
		["money", money.text(-1200), "−$1,200"],
		["money, short", money.tick(-1200), "−$1.2K"],
	])("below zero takes a true minus sign: %s", (_name, written, expected) => {
		expect(written).toBe(expected);
	});

	it.each([
		["a percent of zero below it", percent.text(-0), "0%"],
		["money of zero below it", money.text(-0), "$0"],
		["a percent", percent.text(-0.0001), "−0.01%"],
		["a percent, short", percent.tick(-0.00001), "−0.001%"],
		["money", money.text(-0.001), "−$0.001"],
	])("is zero with no minus, and never zero when it is not: %s", (_name, written, expected) => {
		expect(written).toBe(expected);
	});

	it.each([
		["under a dollar keeps its cents", money.text(0.99), "$0.99"],
		["with cents keeps them", money.text(4.99), "$4.99"],
		["whole is written whole", money.text(1200), "$1,200"],
	])("in full, money %s", (_name, written, expected) => {
		expect(written).toBe(expected);
	});
});
