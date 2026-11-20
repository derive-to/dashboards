import { plainDecimal } from "@derive-to/dashboards-core";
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

/** Doubles from every exponent: a seeded walk over their bit patterns, no NaN or infinity. */
function doubles(count: number): number[] {
	const view = new DataView(new ArrayBuffer(8));
	let seed = 0x2545f491;
	const next = () => {
		seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
		return seed;
	};
	const out: number[] = [];
	while (out.length < count) {
		view.setUint32(0, next());
		view.setUint32(4, next());
		const value = view.getFloat64(0);
		if (Number.isFinite(value) && !Object.is(value, -0)) out.push(value);
	}
	return out;
}

/** Big.js writing every number out in full: no exponent at any size a double reaches. */
const Plain = Big();
Plain.PE = 400;
Plain.NE = -400;

/** The float nearest an exact value, as big.js writes it. */
const nearestFloat = (value: Big) => Number(Plain(value).toString());

describe("a float's plain decimal text", () => {
	it("is big.js's, with every exponent written out, for every double", () => {
		const values = [...EXTREMES, ...doubles(4000)];
		expect(values.map((x) => [x, plainDecimal(x)])).toEqual(
			values.map((x) => [x, Plain(x).toString()]),
		);
		expect(plainDecimal(-0)).toBe("0");
		expect([Number.NaN, Number.POSITIVE_INFINITY].map((x) => plainDecimal(x))).toEqual([
			undefined,
			undefined,
		]);
	});
});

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
