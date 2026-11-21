import type { ResultCell } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { exactSum } from "../src/exact-sum";

// A bar that sums a split is written as the exact sum of its parts' cells, by core's own exact
// arithmetic: one case for each thing the sum must keep.

const decimal = (v: string): ResultCell => ({ t: "decimal", v });

/** What the sum writes for some decimal texts. */
const written = (texts: readonly string[]) => {
	const sum = exactSum(texts.map((text) => decimal(text)));
	return sum !== null && typeof sum === "object" && "v" in sum ? sum.v : sum;
};

describe("the exact sum of a split's parts", () => {
	it("keeps every digit of an amount past what a float holds", () => {
		expect(written(["9007199254740993", "0.01"])).toBe("9007199254740993.01");
		expect(written(["123456789012345678901234567890.123456", "-0.000001"])).toBe(
			"123456789012345678901234567890.123455",
		);
	});

	it("is written at the longest scale of its parts, as a decimal cell", () => {
		expect(exactSum([decimal("12.5"), decimal("0.25")])).toEqual(decimal("12.75"));
		expect(exactSum([decimal("1.50"), decimal("1.50")])).toEqual(decimal("3.00"));
		expect(exactSum([decimal("-0.05"), decimal("0.05")])).toEqual(decimal("0.00"));
	});

	it("reads every cell by core's one reader of digits: a float's shortest digits, an exponent written out", () => {
		expect(exactSum([3, decimal("0.5")])).toEqual(decimal("3.5"));
		expect(exactSum([decimal("1"), 0.1])).toEqual(decimal("1.1"));
		expect(exactSum([decimal("1"), decimal("1e3")])).toEqual(decimal("1001"));
	});

	it("is not known with no cells, or where a part is no number", () => {
		expect(exactSum([])).toBeUndefined();
		expect(exactSum([decimal("1"), null])).toBeUndefined();
		expect(exactSum([decimal("1"), { mark: "other" }])).toBeUndefined();
	});
});
