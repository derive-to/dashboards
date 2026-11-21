import { Big } from "big.js";
import { describe, expect, it } from "vitest";
import { otherChange } from "../src/drill-change";
import type { Answered } from "../src/execute";

/**
 * Laws of Other's change on a float line, at the extremes a double reaches: 1e21 and past,
 * where JavaScript writes an exponent even in `toFixed`, the largest double, the smallest
 * subnormal, and the negatives. Big.js, the standard decimal library, is the reference.
 */
const EXTREMES = [
	0, 1e-7, 1.25e-3, 123.456, 9007199254740992, 1e21, 1.5e21, 9.87654321e21, 1e22, 1e100, 1e300,
	1.7976931348623157e308, 5e-324, 2.5e-300, -1e21, -1.7976931348623157e308, -5e-324,
];

/** Big.js writing every number out in full: no exponent at any size a double reaches. */
const Plain = Big();
Plain.PE = 400;
Plain.NE = -400;

/** The float nearest an exact value, as big.js writes it. */
const nearestFloat = (value: Big) => Number(Plain(value).toString());

/** A Breakdown of the change: one kept group, Other, and the total. */
function breakdown(total: number, kept: number, other: number): Answered {
	const float = (id: string, role: string) => ({ id, role, label: id, type: "float" });
	return {
		columns: [
			{ id: "d1", role: "dimension", label: "Team", type: "string" },
			float("m1", "measure"),
			float("c1", "calc"),
			float("c2", "calc"),
			float("c3", "calc"),
		],
		rows: [
			["Core", kept, kept, 0, 0],
			[{ mark: "other" }, other, null, null, null],
			[{ mark: "all" }, total, total, 0, 0],
		],
		status: "complete",
		receipt: {},
	} as unknown as Answered;
}

/** Every total, kept group and Other of the extremes. */
const LINES = EXTREMES.flatMap((total) =>
	EXTREMES.flatMap((kept) => [0, 1e21, 5e-324].map((other) => ({ total, kept, other }))),
);

describe("Other's change over several kept groups", () => {
	it("is filled in exactly, so the listed changes add up to the whole", () => {
		const line: Answered = {
			...breakdown(0, 0, 0),
			rows: [
				["Core", 2.3, 1.1, 1.2, 1.2],
				["Web", 1.15, 1.15, 0, 0],
				[{ mark: "other" }, 0.4, null, null, null],
				[{ mark: "all" }, 3.85, 2.45, 1.4, 1.4],
			],
		};
		// Before: 2.45 - 1.10 - 1.15 = 0.20; change: 0.40 - 0.20 = 0.20.
		expect(otherChange(line).rows[2]).toEqual([{ mark: "other" }, 0.4, 0.2, 0.2, 0.2]);
	});
});

describe("Other's change at the extremes", () => {
	it("is filled in, and is big.js's difference of the exact values", () => {
		const filled = LINES.map(({ total, kept, other }) => ({
			line: [total, kept, other],
			row: otherChange(breakdown(total, kept, other)).rows[1],
		}));
		const expected = LINES.map(({ total, kept, other }) => {
			const was = Plain(total).minus(kept);
			const change = Plain(other).minus(was);
			return {
				line: [total, kept, other],
				row: [
					{ mark: "other" },
					other,
					nearestFloat(was),
					nearestFloat(change),
					nearestFloat(change.abs()),
				],
			};
		});
		expect(filled).toEqual(expected);
	});
});

describe("Other's change from exact cells", () => {
	const exact = (v: string) => ({ t: "decimal" as const, v });
	const line = (total: string, kept: string, other: string): Answered => ({
		...breakdown(0, 0, 0),
		rows: [
			["Core", exact(kept), exact(kept), 0, 0],
			[{ mark: "other" }, exact(other), null, null, null],
			[{ mark: "all" }, exact(total), exact(total), 0, 0],
		],
	});

	it("reads every cell's numbers by core's one reader, an exponent written out", () => {
		const row = otherChange(line("1.5E+2", "100.25", "0.0000001")).rows[1];
		expect(row).toEqual([
			{ mark: "other" },
			exact("0.0000001"),
			exact("49.7500000"),
			exact("-49.7499999"),
			exact("49.7499999"),
		]);
	});
});
