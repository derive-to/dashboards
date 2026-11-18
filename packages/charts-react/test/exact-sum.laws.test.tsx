import { formatExact, parseExact, type ResultCell, sumLinear } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { exactSum } from "../src/exact-sum";

// A bar that sums a split is written as the exact sum of its parts' cells. A browser adds them
// with whole numbers and text, so a chart tile brings no decimal library to the page. Core's
// `exact/` owns exact values, with its decimal library; these laws hold the browser's sum to
// core's, digit for digit, over every pair and every three of a small world of decimals: signs,
// zeros written every way, scales that differ, and amounts past what a float holds.

const DECIMALS = [
	"0",
	"-0",
	"0.00",
	"1",
	"-1",
	"12.5",
	"12.50",
	"-0.05",
	"007.5",
	"99.99",
	"-99.99",
	"0.000001",
	"9007199254740993",
	"-9007199254740993.01",
	"123456789012345678901234567890.123456",
];

const decimal = (v: string): ResultCell => ({ t: "decimal", v });
const placesOf = (text: string) => text.split(".")[1]?.length ?? 0;

/** Core's own exact sum of decimal texts, at the longest scale among them. */
function coreSum(texts: readonly string[]): string {
	const scale = Math.max(0, ...texts.map((text) => placesOf(text)));
	const { sum } = sumLinear(
		[1n],
		texts.map((text) => [parseExact(text, scale) ?? null]),
	);
	return formatExact(sum ?? 0n, scale);
}

const PAIRS = DECIMALS.flatMap((a) => DECIMALS.map((b) => [a, b]));
const THREES = PAIRS.flatMap((pair) => DECIMALS.map((c) => [...pair, c]));

/** What the browser's sum writes for some decimal texts. */
const written = (texts: readonly string[]) => {
	const sum = exactSum(texts.map((text) => decimal(text)));
	return sum !== null && typeof sum === "object" && "v" in sum ? sum.v : sum;
};

describe("the exact sum of a split's parts", () => {
	it("is core's own sum of the same decimals, digit for digit", () => {
		const lists = [...DECIMALS.map((a) => [a]), ...PAIRS, ...THREES];
		expect(lists.map((list) => written(list))).toEqual(lists.map((list) => coreSum(list)));
	});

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

	it("takes a whole number a float holds exactly as its own digits", () => {
		expect(exactSum([3, decimal("0.5")])).toEqual(decimal("3.5"));
	});

	it("is not known with no cells, or where a part has no exact digits", () => {
		expect(exactSum([])).toBeUndefined();
		expect(exactSum([decimal("1"), 0.1])).toBeUndefined();
		expect(exactSum([decimal("1"), null])).toBeUndefined();
		expect(exactSum([decimal("1"), decimal("1e3")])).toBeUndefined();
	});
});
