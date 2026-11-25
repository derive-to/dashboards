import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { sizeCap, sizedRadii } from "../src/scale/sized";

// Laws of the size a dot is as large as it may be (`sizeCap`), which a scatter and a swarm share.
// One huge size shrinks no other dot: of any n sizes and one more at least ten times the largest
// of them, the largest of the n is drawn as wide as it is without that one, whether n is one, a
// dozen, or hundreds. And of fewer than 21 sizes where none is more than four times the next
// below it (plan tiers, a spread of accounts), every dot's area is in proportion to its size:
// none is drawn as large as a smaller one.

/** The least and the most radius a sized dot is drawn at, a swarm's. */
const RADIUS = { least: 2.5, most: 14 };

/** A size's radius among these sizes. */
const radiusOf = (sizes: readonly number[], size: number) =>
	sizedRadii(sizeCap(sizes), RADIUS)(size);

/** A size: whole or not, at zero or above, often alike. */
const size = fc.oneof(
	fc.integer({ min: 0, max: 5000 }),
	fc.double({ min: 0, max: 1e6, noNaN: true }),
	fc.constantFrom(0, 500, 5000),
);

/** Some sizes: any count, and often the counts where a rule on few sizes meets one on many. */
const sizes = fc.oneof(
	fc
		.constantFrom(1, 2, 3, 4, 5, 8, 12, 19, 20, 21)
		.chain((n) => fc.array(size, { minLength: n, maxLength: n })),
	fc.array(size, { minLength: 1, maxLength: 120 }),
);

/** A dot's radius when its area is in proportion to its size among these, the largest at the most. */
const inProportion = (among: readonly number[], one: number) =>
	Math.max(RADIUS.least, RADIUS.most * Math.sqrt(one / Math.max(...among)));

/** Each size's radius off its radius in proportion, by more than float error. */
const outOfProportion = (among: readonly number[]) =>
	among.filter((one) => Math.abs(radiusOf(among, one) - inProportion(among, one)) > 1e-9);

/** A run of sizes from `least`, each the one before times its step. */
function climbing(least: number, steps: readonly number[]): number[] {
	const run = [least];
	for (const step of steps) run.push((run.at(-1) ?? least) * step);
	return run;
}

/** Fewer than 21 sizes above zero, none more than four times the next below it, in any order. */
const close = fc
	.tuple(
		fc.double({ min: 0.01, max: 1e5, noNaN: true }),
		fc.array(fc.double({ min: 1, max: 4, noNaN: true }), { maxLength: 19 }),
	)
	.chain(([least, steps]) =>
		fc.shuffledSubarray(climbing(least, steps), { minLength: steps.length + 1 }),
	);

/** Plan tiers: eight accounts at $49, three at $99 and one at $299. */
const TIERS = [...Array.from({ length: 8 }, () => 49), 99, 99, 99, 299];
/** Eight accounts from $500 to $5,000. */
const SPREAD = [500, 900, 1400, 2200, 3100, 4000, 4500, 5000];

/** How many times the largest of the others the huge one is. */
const times = fc.double({ min: 10, max: 1e6, noNaN: true });

describe("law: one huge size shrinks no other dot", () => {
	it("draws the largest of the others as wide with the huge one as without it, for any count", () => {
		fc.assert(
			fc.property(sizes, times, (others, by) => {
				const largest = Math.max(...others);
				const huge = Math.max(largest, 1) * by;
				expect(radiusOf([...others, huge], largest)).toBeGreaterThanOrEqual(
					radiusOf(others, largest),
				);
			}),
			{
				examples: [
					[[1], 10],
					[[500, 900, 4000], 25],
					[Array.from({ length: 19 }, () => 500), 10],
				],
			},
		);
	});
});

describe("law: of fewer than 21 sizes, none far past the next, every dot is in proportion", () => {
	it("draws every dot's area in proportion to its size", () => {
		fc.assert(
			fc.property(close, (given) => {
				expect(outOfProportion(given)).toEqual([]);
			}),
			{ examples: [[TIERS], [SPREAD]] },
		);
	});

	it("caps the one huge size past them at the largest of the rest", () => {
		const given = [...SPREAD, 100_000];
		expect(radiusOf(given, 100_000)).toBe(RADIUS.most);
		expect(SPREAD.map((one) => radiusOf(given, one))).toEqual(
			SPREAD.map((one) => inProportion(SPREAD, one)),
		);
	});
});
