import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { unusualPoints } from "../src/notes/unusual";

// The unusual-point rule: robust, bounded and blind to order and scale. It names at most `most`
// points, never a missing one, none in a flat or short series; it finds a spike planted in a
// steady series; and moving or stretching every value moves nothing it finds.

const series = fc.array(fc.option(fc.integer({ min: -1000, max: 1000 }), { nil: null }), {
	maxLength: 60,
});

describe("unusual points", () => {
	it("names at most three points, each with a value, the furthest out first", () => {
		fc.assert(
			fc.property(series, (values) => {
				const found = unusualPoints(values);
				expect(found.length).toBeLessThanOrEqual(3);
				for (const u of found) expect(values[u.index]).not.toBeNull();
				for (let i = 1; i < found.length; i++)
					expect(found[i - 1]?.score).toBeGreaterThanOrEqual(found[i]?.score ?? 0);
			}),
		);
	});

	it("names none in a flat series or one shorter than seven values", () => {
		fc.assert(
			fc.property(fc.integer(), fc.integer({ min: 0, max: 40 }), (v, n) => {
				expect(unusualPoints(Array.from({ length: n }, () => v))).toEqual([]);
			}),
		);
		expect(unusualPoints([1, 2, 3, 400, 5, 6])).toEqual([]);
	});

	it("finds a spike planted in a steady series, in its direction", () => {
		fc.assert(
			fc.property(
				fc.array(fc.integer({ min: 90, max: 110 }), { minLength: 10, maxLength: 40 }),
				fc.nat(),
				fc.boolean(),
				(steady, at, up) => {
					const index = at % steady.length;
					const values = steady.map((v, i) => (i === index ? (up ? 1000 : -1000) : v));
					const [first] = unusualPoints(values);
					expect(first).toMatchObject({ index, direction: up ? "up" : "down" });
				},
			),
		);
	});

	it("finds the same points when every value is moved or stretched", () => {
		fc.assert(
			fc.property(
				series,
				fc.integer({ min: -500, max: 500 }),
				fc.integer({ min: 1, max: 9 }),
				(values, shift, scale) => {
					const moved = values.map((v) => (v === null ? null : v * scale + shift));
					const indexes = (vs: readonly (number | null)[]) => unusualPoints(vs).map((u) => u.index);
					expect(indexes(moved)).toEqual(indexes(values));
				},
			),
		);
	});
});
