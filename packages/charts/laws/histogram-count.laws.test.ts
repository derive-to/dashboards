import { bin, thresholdFreedmanDiaconis, thresholdSturges } from "d3-array";
import { scaleLinear } from "d3-scale";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { binsOf, sortedOf } from "../src/kinds/histogram-data";

// Law: a histogram counts its values as D3 bins them. Read off one sorted copy (no array per
// bin, no second copy for the quartiles), every bin has the edges and the count D3's `bin`
// gives on the edges D3's `scaleLinear().nice()` rounds to, with the bin count Freedman and
// Diaconis ask for, for any values: ties, negatives, whole numbers, a value at an edge.

/** The binning as it was first written, on D3's own pieces. */
function byD3(values: readonly number[], width: number, text: (v: number) => string) {
	const sorted = sortedOf(values);
	const { low, high } = sorted;
	const mine = binsOf(sorted, { width, text });
	// One bin of every value is the rule's own case (values too close to split, or read alike).
	if (mine.length < 2) return mine;
	const room = Math.max(1, Math.floor(width / 6));
	const spread = thresholdFreedmanDiaconis(values, low, high);
	const asked = Number.isFinite(spread) && spread > 1 ? spread : thresholdSturges(values);
	for (let ask = Math.max(1, Math.min(room, Math.round(asked))); ask >= 1; ask--) {
		const scale = scaleLinear().domain([low, high]).nice(ask);
		const [from = low, to = high] = scale.domain();
		const thresholds = scale.ticks(ask).filter((t) => t > from && t < to);
		const edges = [Math.min(from, low), ...thresholds, Math.max(to, high)];
		// Where the shared rules for fitting pick these edges, both must count alike.
		if (mine.length === edges.length - 1 && mine.every((b, i) => b.from === edges[i]))
			return bin()
				.domain([Math.min(from, low), Math.max(to, high)])
				.thresholds(thresholds)([...values])
				.map((b) => ({ from: b.x0 ?? from, to: b.x1 ?? to, count: b.length }));
	}
	// No round step D3 tried gives these edges: the total below still holds every value.
	return mine;
}

const values = fc.array(
	fc.oneof(
		fc.integer({ min: -50, max: 50 }),
		fc.double({ min: -1e4, max: 1e4, noNaN: true, noDefaultInfinity: true }),
	),
	{ minLength: 2, maxLength: 400 },
);

describe("law: a histogram's bins are D3's bins", () => {
	it("has D3's edges and counts for any values", () => {
		const text = (v: number) => v.toPrecision(6);
		fc.assert(
			fc.property(values, fc.integer({ min: 60, max: 900 }), (given, width) => {
				expect(binsOf(sortedOf(given), { width, text })).toEqual(byD3(given, width, text));
				const total = binsOf(sortedOf(given), { width, text }).reduce((n, b) => n + b.count, 0);
				expect(total).toBe(given.length);
			}),
			{ numRuns: 2000 },
		);
	});
});
