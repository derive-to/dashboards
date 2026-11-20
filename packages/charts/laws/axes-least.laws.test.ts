import { describe, expect, it } from "vitest";
import { valueAxis } from "../src/scale/value";

/**
 * An axis over the smallest span a float can hold. D3 has no step for two values a float's
 * least normal step either side of zero and throws rather than name a number, so the axis must
 * not ask it for one: it keeps its values' own ends, as it does for any span too small to
 * round. Found by the natural-height law's inputs.
 */
describe("the value axis over a span too small to step", () => {
	const tiny = 2.2250738585072014e-308;

	it.each(["always", "near"] as const)(
		"keeps its values' ends and does not throw, zero %s",
		(zero) => {
			for (let count = 2; count <= 8; count++) {
				const axis = valueAxis([-tiny, tiny], { zero, count, reads: undefined });
				expect(axis.min).toBeLessThanOrEqual(-tiny);
				expect(axis.max).toBeGreaterThanOrEqual(tiny);
				expect(axis.ticks.length).toBeGreaterThanOrEqual(2);
			}
		},
	);
});
