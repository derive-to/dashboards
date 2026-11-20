import { scaleLinear, scaleSqrt } from "d3-scale";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { niceSpan, spanTicks, sqrtScale } from "../src/scale/linear";

// Law: the charts' number-only scales are D3's, to the bit. `niceSpan` and `spanTicks` give the
// ends and ticks `scaleLinear().nice(count)` gives, and `sqrtScale` places a value where a
// clamped `scaleSqrt` does, for any span: wide, tiny, reversed, flat, below zero.

/** A float of any size a chart may meet, from 1e-12 to 1e12 either side of zero. */
const value = fc.oneof(
	fc.double({ min: -1e12, max: 1e12, noNaN: true }),
	fc.double({ min: -1e-9, max: 1e-9, noNaN: true }),
	fc.integer({ min: -1_000_000, max: 1_000_000 }),
	fc.constant(0),
);

/** What a call gives: its value, or the error it throws. */
const outcome = (call: () => unknown) => {
	try {
		return { value: call() };
	} catch (error) {
		return { error: String(error) };
	}
};

describe("law: niceSpan and spanTicks are scaleLinear's nice ends and ticks", () => {
	it("for any span and count", () => {
		fc.assert(
			fc.property(value, value, fc.integer({ min: 1, max: 12 }), (a, b, count) => {
				const d3 = scaleLinear().domain([a, b]).nice(count);
				const ends = niceSpan(a, b, count);
				expect(ends).toEqual(d3.domain());
				// A span D3 cannot tick (one too tiny for a float step) fails alike in both.
				expect(outcome(() => spanTicks(ends[0], ends[1], count))).toEqual(
					outcome(() => d3.ticks(count)),
				);
			}),
			{ numRuns: 5000 },
		);
	});
});

describe("law: sqrtScale is a clamped scaleSqrt", () => {
	it("for any domain, range and value", () => {
		const positive = fc.double({ min: 0, max: 1e9, noNaN: true });
		fc.assert(
			fc.property(positive, positive, positive, value, (cap, r0, r1, x) => {
				const d3 = scaleSqrt().domain([0, cap]).range([r0, r1]).clamp(true);
				expect(sqrtScale([0, cap], [r0, r1])(x)).toBe(d3(x));
			}),
			{ numRuns: 5000 },
		);
	});
});
