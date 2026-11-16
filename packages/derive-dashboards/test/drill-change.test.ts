import { describe, expect, it } from "vitest";
import { otherChange } from "../src/drill-change";
import type { Answered } from "../src/execute";

/** A Breakdown of the change of a float line: two kept groups, Other, and the total. */
const answer = {
	columns: [
		{ id: "d1", role: "dimension", label: "Team", type: "string" },
		{ id: "m1", role: "measure", label: "Hours", type: "float" },
		{ id: "c1", role: "calc", label: "Before", type: "float" },
		{ id: "c2", role: "calc", label: "Change", type: "float" },
		{ id: "c3", role: "calc", label: "Size of change", type: "float" },
	],
	rows: [
		["Core", 2.3, 1.1, 1.2, 1.2],
		["Web", 1.15, 1.15, 0, 0],
		[{ mark: "other" }, 0.4, null, null, null],
		[{ mark: "all" }, 3.85, 2.45, 1.4, 1.4],
	],
	status: "complete",
	receipt: {},
} as unknown as Answered;

describe("Other's change on a float line", () => {
	it("is filled in exactly, so the listed changes add up to the whole", () => {
		const other = otherChange(answer).rows[2];
		// Before: 2.45 - 1.10 - 1.15 = 0.20; change: 0.40 - 0.20 = 0.20.
		expect(other).toEqual([{ mark: "other" }, 0.4, 0.2, 0.2, 0.2]);
	});
});

describe("Other's change on a line of very small floats", () => {
	it("is filled in from their exponent form too", () => {
		const tiny = {
			...answer,
			rows: [
				["Core", 3e-7, 1e-7, 2e-7, 2e-7],
				[{ mark: "other" }, 1e-7, null, null, null],
				[{ mark: "all" }, 4e-7, 2e-7, 2e-7, 2e-7],
			],
		} as unknown as Answered;
		expect(otherChange(tiny).rows[1]).toEqual([{ mark: "other" }, 1e-7, 1e-7, 0, 0]);
	});
});
