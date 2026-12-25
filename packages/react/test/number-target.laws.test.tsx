import type { ResultColumn } from "@derive-to/dashboards-core";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { readTarget } from "../src/renderers/number-target";

// A number against its target is missed exactly when it is on the wrong side: past a limit (a
// measure better lower), or short of a goal (better higher). A measure that says neither way is
// never missed, and a number at its target never is.

type Way = "higher" | "lower" | "neither";
const column = (way: Way): ResultColumn => ({
	id: "m1",
	role: "measure",
	label: "Value",
	type: "int",
	additive: true,
	...(way === "neither" ? {} : { better: way }),
});
/** The wrong side of a target, for a measure better one way. */
const wrongSide = (value: number, target: number, way: Way) =>
	(way === "lower" && value > target) || (way === "higher" && value < target);
const STANDS = { "-1": "under", "0": "at", "1": "over" } as const;
const standing = (value: number, target: number) =>
	STANDS[String(Math.sign(value - target)) as keyof typeof STANDS];
const TARGET: ResultColumn = { id: "c1", role: "calc", label: "Target", type: "int" };

describe("a number against its target, any number and any target", () => {
	it("is missed exactly when it is past a limit or short of a goal", () => {
		fc.assert(
			fc.property(
				fc.integer({ min: -500, max: 500 }),
				fc.integer({ min: -500, max: 500 }),
				fc.constantFrom<Way>("higher", "lower", "neither"),
				(value, target, way) => {
					const read = readTarget(
						{ column: column(way), cell: value },
						{ column: TARGET, cell: target },
						{},
					);
					expect(read?.missed).toBe(wrongSide(value, target, way));
					expect(read?.stands).toBe(standing(value, target));
				},
			),
		);
	});
});
