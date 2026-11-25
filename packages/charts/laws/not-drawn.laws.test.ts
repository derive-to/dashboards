import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { cases, misgrouped } from "./not-drawn";

/**
 * Every line under a plot that names what was not drawn groups the names by why, one group a
 * reason, in every kind and every arrangement, with the same words for the same reason in every
 * kind: no value, below zero, zero, too small to draw, no paths (and, for want of room, not
 * shown). So a reader never meets a missing value and a value below zero under one word.
 */
describe("a line that names what a chart did not draw", () => {
	it("puts every name in the group of its own reason, in the same words in every kind", () => {
		fc.assert(
			fc.property(cases, (drawn) => {
				expect(drawn.flatMap((one) => misgrouped(one))).toEqual([]);
			}),
		);
	});
});
