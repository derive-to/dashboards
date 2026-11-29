import { describe, expect, it } from "vitest";
import { bandsOf, countsIn, medianOf, onePoint, sharesIn, sortedOf } from "../src/data/bands";
import { binsOf } from "../src/kinds/histogram-data";

// One case for each rule of the bands a spread is cut into, which a histogram's bins, a density
// chart's curves and a swarm's curves all read: round edges that hold every value, whole edges
// for whole things, one band for values that read alike, a group counted in bands it did not
// make, and shares that are its counts over its own count.

const text = String;

/** Scores from 12 to 94, most of them in the sixties and seventies. */
const SCORES = [12, 18, 41, 55, 60, 61, 62, 64, 66, 70, 71, 71, 73, 75, 78, 80, 83, 88, 92, 94];

/** Bands for a plot 480 wide, about five asked for: twenties, from 0 to 100. */
const FIVE = { width: 480, text, count: 5 };

describe("the bands of a spread", () => {
	it("are even, on round edges, and hold the least and the greatest value", () => {
		expect(bandsOf(sortedOf(SCORES), FIVE)).toEqual([
			{ from: 0, to: 20 },
			{ from: 20, to: 40 },
			{ from: 40, to: 60 },
			{ from: 60, to: 80 },
			{ from: 80, to: 100 },
		]);
	});

	it("are about as many as asked for, on the round step nearest that many", () => {
		const bands = bandsOf(sortedOf(SCORES), { width: 480, text, count: 10 });
		expect(bands.map((band) => band.to - band.from)).toEqual(bands.map(() => 10));
		expect([bands[0]?.from, bands.at(-1)?.to]).toEqual([10, 100]);
	});

	it("are as many as the data's own spread asks for when none are asked", () => {
		const even = Array.from({ length: 1000 }, (_v, i) => i);
		// Freedman and Diaconis ask for ten of a thousand values spread evenly.
		expect(bandsOf(sortedOf(even), { width: 480, text })).toHaveLength(10);
	});

	it.each([
		{ name: "asked for more than whole numbers allow", values: [1, 2, 2, 3, 3, 3, 4], count: 40 },
		{ name: "left to the data", values: [0, 1, 1, 2, 2, 2, 3, 5, 8], count: undefined },
	])("of whole things are never narrower than one: $name", ({ values, count }) => {
		const bands = bandsOf(sortedOf(values), { width: 640, text, whole: true, count });
		const edges = bands.flatMap((band) => [band.from, band.to]);
		expect(edges.filter((edge) => !Number.isInteger(edge))).toEqual([]);
		expect(bands.filter((band) => band.to - band.from < 1)).toEqual([]);
	});

	it("are no more than the width has room for", () => {
		const values = Array.from({ length: 400 }, (_v, i) => (i * 7919) % 1000);
		expect(bandsOf(sortedOf(values), { width: 30, text }).length).toBeLessThanOrEqual(5);
	});

	it.each([
		{ name: "no values", values: [], bands: [] },
		{ name: "one value", values: [5], bands: [{ from: 5, to: 5 }] },
		{ name: "values all alike", values: [7, 7, 7], bands: [{ from: 7, to: 7 }] },
	])("are $name's own: none, or one band from the least to the greatest", ({ values, bands }) => {
		expect(bandsOf(sortedOf(values), { width: 480, text })).toEqual(bands);
	});

	it("are one band when the measure writes every value alike, and say so", () => {
		const cents = (value: number) => value.toFixed(0);
		const bands = bandsOf(sortedOf([100, 100.2, 100.4]), { width: 480, text: cents });
		expect(bands).toEqual([{ from: 100, to: 100.4 }]);
		expect(onePoint(bands, cents)).toBe(true);
		expect(onePoint(bandsOf(sortedOf(SCORES), FIVE), text)).toBe(false);
	});
});

describe("a group counted in shared bands", () => {
	const bands = bandsOf(sortedOf(SCORES), FIVE);

	it("has each value in one band, the last band holding its upper edge", () => {
		expect(countsIn(sortedOf(SCORES), bands)).toEqual([2, 0, 2, 11, 5]);
		expect(countsIn(sortedOf([20, 40, 100]), bands)).toEqual([0, 1, 1, 0, 1]);
	});

	it("has shares that are its counts over its own count, and sum to one", () => {
		const shares = sharesIn(sortedOf([61, 62, 81, 99]), bands);
		expect(shares).toEqual([0, 0, 0, 0.5, 0.5]);
		expect(sharesIn(sortedOf(SCORES), bands).reduce((sum, share) => sum + share, 0)).toBeCloseTo(
			1,
			12,
		);
	});

	it.each([
		{ name: "no values", values: [], shares: [0, 0, 0, 0, 0] },
		{ name: "no bands", values: [1, 2], shares: [] },
	])("has no share to give of $name", ({ values, shares }) => {
		const cut = shares.length === 0 ? [] : bands;
		expect(sharesIn(sortedOf(values), cut)).toEqual(shares);
		expect(countsIn(sortedOf(values), cut)).toEqual(shares);
	});
});

describe("the middle of some values", () => {
	it.each([
		{ values: [3, 1, 2], median: 2 },
		{ values: [4, 1, 2, 3], median: 2.5 },
		{ values: [], median: undefined },
	])("of $values is $median", ({ values, median }) => {
		expect(medianOf(values)).toBe(median);
	});
});

describe("a histogram's bins", () => {
	it("are the shared bands, each with how many values it holds", () => {
		const sorted = sortedOf(SCORES);
		const bands = bandsOf(sorted, { width: 480, text });
		const counts = countsIn(sorted, bands);
		expect(binsOf(sorted, { width: 480, text })).toEqual(
			bands.map((band, i) => ({ ...band, count: counts[i] })),
		);
		expect(binsOf(sorted, { width: 480, text, bins: 5 })).toEqual(
			bandsOf(sorted, FIVE).map((band, i) => ({ ...band, count: [2, 0, 2, 11, 5][i] })),
		);
	});
});
