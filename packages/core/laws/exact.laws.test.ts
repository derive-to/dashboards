import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	compareBytes,
	decodeOrdered,
	divideExact,
	encodeOrdered,
	formatExact,
	parseExact,
	rowValue,
	sumLinear,
} from "../src/index";

/** Exact numbers well past 64 bits, in both signs, and small ones where edge cases live. */
const exact = fc.oneof(
	fc.bigInt({ min: -(10n ** 70n), max: 10n ** 70n }),
	fc.bigInt({ min: -300n, max: 300n }),
	fc.constantFrom(0n, 1n, -1n, 255n, 256n, -255n, -256n, 2n ** 63n, -(2n ** 63n), 2n ** 64n),
);
const sign = (n: bigint | number) => (n > 0 ? 1 : n < 0 ? -1 : 0);
const abs = (n: bigint) => (n < 0n ? -n : n);

describe("the ordered encoding", () => {
	it("sorts bytes exactly as the numbers sort", () => {
		fc.assert(
			fc.property(exact, exact, (a, b) => {
				return sign(compareBytes(encodeOrdered(a), encodeOrdered(b))) === sign(a - b);
			}),
			{ numRuns: 5000 },
		);
	});

	it("decodes to the number it encoded", () => {
		fc.assert(
			fc.property(exact, (a) => decodeOrdered(encodeOrdered(a)) === a),
			{ numRuns: 2000 },
		);
	});
});

describe("exact text", () => {
	it("parses back to the value it was formatted from, at any scale", () => {
		fc.assert(
			fc.property(exact, fc.integer({ min: 0, max: 12 }), (value, scale) => {
				return parseExact(formatExact(value, scale), scale) === value;
			}),
		);
	});

	it("refuses text that is not a decimal or has too many places", () => {
		for (const bad of ["", "1e5", "1.", ".5", "NaN", "Infinity", "1,000", " 1", "1.234"]) {
			expect(parseExact(bad, 2)).toBeUndefined();
		}
	});
});

describe("exact division", () => {
	it("is the nearest value, and on a tie the even one", () => {
		fc.assert(
			fc.property(exact, exact, fc.integer({ min: 0, max: 8 }), (n, d, places) => {
				const q = divideExact(n, d, places);
				if (d === 0n) return q === null;
				if (q === null) return false;
				// |n * 10^places - q * d| is the error times |d|. Nearest: twice it is at most |d|.
				const error = abs(n * 10n ** BigInt(places) - q * d) * 2n;
				const nearest = error <= abs(d);
				const tieIsEven = error !== abs(d) || q % 2n === 0n;
				return nearest && tieIsEven;
			}),
			{ numRuns: 5000 },
		);
	});
});

describe("exact sums", () => {
	const operand = fc.option(exact, { nil: null });
	const rows = fc.array(fc.tuple(operand, operand), { maxLength: 8 });
	const coefficients = fc.tuple(fc.bigInt({ min: -9n, max: 9n }), fc.bigInt({ min: -9n, max: 9n }));

	it("do not depend on row order", () => {
		fc.assert(
			fc.property(coefficients, rows, (c, r) => {
				expect(sumLinear(c, r.toReversed())).toEqual(sumLinear(c, r));
			}),
		);
	});

	it("skip a row with any null operand, in the sum and in the count", () => {
		fc.assert(
			fc.property(coefficients, rows, (c, r) => {
				const whole = r.filter(([a, b]) => a !== null && b !== null);
				expect(sumLinear(c, r)).toEqual(sumLinear(c, whole));
				expect(sumLinear(c, r).count).toBe(whole.length);
			}),
		);
	});

	it("are null for a group where no row contributes", () => {
		expect(sumLinear([1n, 1n], [])).toEqual({ sum: null, count: 0 });
		expect(sumLinear([1n, 1n], [[5n, null]])).toEqual({ sum: null, count: 0 });
		expect(rowValue([2n, -1n], [10n, 3n])).toBe(17n);
	});

	it("do not overflow where the parts are huge and the total is small", () => {
		const big = 2n ** 63n - 1n;
		expect(
			sumLinear(
				[1n, 1n],
				[
					[big, -big],
					[big, -big],
					[1n, 0n],
				],
			).sum,
		).toBe(1n);
	});
});
