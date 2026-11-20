import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { topAsWritten } from "../src/data/format";

// Law: `topAsWritten` picks what a stable sort from the largest down would put first, and says
// nothing when the top two read alike, for any values with ties, infinities and things it may
// not name; and it reads each value once, so "highest" over a 200x500 grid costs one pass.

/** The rule as it was first written: sort every counted thing, then compare the top two. */
function bySorting<T>(
	things: readonly T[],
	value: (thing: T) => number,
	text: (value: number) => string,
	counts: (thing: T) => boolean,
): T | undefined {
	if (things.length < 2) return undefined;
	const [first, second] = things.filter((t) => counts(t)).toSorted((a, b) => value(b) - value(a));
	if (first === undefined) return undefined;
	const tied = second !== undefined && text(value(first)) === text(value(second));
	return tied ? undefined : first;
}

const values = fc.array(
	fc.oneof(
		fc.integer({ min: -5, max: 5 }),
		fc.double({ min: -1e6, max: 1e6, noNaN: true }),
		fc.constantFrom(Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY),
	),
	{ maxLength: 30 },
);

describe("law: topAsWritten is the first of a stable sort, in one pass", () => {
	it("picks the same thing as sorting every value", () => {
		fc.assert(
			fc.property(values, fc.integer({ min: 0, max: 3 }), (given, every) => {
				const things = given.map((v, i) => ({ v, i }));
				const counts = (t: { i: number }) => every === 0 || t.i % every !== 0;
				const text = (v: number) => (Number.isFinite(v) ? v.toFixed(0) : String(v));
				const value = (t: { v: number }) => t.v;
				expect(topAsWritten(things, value, text, counts)).toBe(
					bySorting(things, value, text, counts),
				);
			}),
			{ numRuns: 3000 },
		);
	});

	it("reads each value once", () => {
		fc.assert(
			fc.property(values, (given) => {
				let reads = 0;
				topAsWritten(
					given,
					(v) => {
						reads += 1;
						return v;
					},
					String,
				);
				expect(reads).toBeLessThanOrEqual(given.length);
			}),
		);
	});
});
