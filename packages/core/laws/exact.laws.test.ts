import { Big } from "big.js";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { divideExact, EXACT_LIMIT } from "../src/exact/decimal";
import { OPERAND_LIMIT } from "../src/exact/stored";
import { plainDecimal } from "../src/exact/text";
import { formatsIn, MINUS, writeStyled } from "../src/format/write";
import { formatExact, parseExact, rowValue, sumLinear } from "../src/index";
import { MAX_COEFFICIENT, MAX_EXACT_TERMS } from "../src/model/validate/members";

/** Exact numbers well past 64 bits, in both signs, and small ones where edge cases live. */
const exact = fc.oneof(
	fc.bigInt({ min: -(10n ** 70n), max: 10n ** 70n }),
	fc.bigInt({ min: -300n, max: 300n }),
	fc.constantFrom(0n, 1n, -1n, 255n, 256n, -255n, -256n, 2n ** 63n, -(2n ** 63n), 2n ** 64n),
);
const abs = (n: bigint) => (n < 0n ? -n : n);

describe("exact text", () => {
	it("parses back to the value it was formatted from, at any scale", () => {
		fc.assert(
			fc.property(exact, fc.integer({ min: 0, max: 12 }), (value, scale) => {
				return parseExact(formatExact(value, scale), scale) === value;
			}),
		);
	});

	it("refuses text that is not a decimal or has too many places", () => {
		for (const bad of [
			"",
			"1e5",
			"1e3",
			"1.",
			"5.",
			".5",
			"NaN",
			"Infinity",
			"1,000",
			" 1",
			"1.234",
		]) {
			expect(parseExact(bad, 2)).toBeUndefined();
		}
	});
});

describe("exact division", () => {
	it("is the nearest value, and on a tie the one farther from zero", () => {
		fc.assert(
			fc.property(exact, exact, fc.integer({ min: 0, max: 8 }), (n, d, places) => {
				const q = divideExact(n, d, places);
				if (d === 0n) return q === null;
				if (q === null) return false;
				// |n * 10^places - q * d| is the error times |d|. Nearest: twice it is at most |d|.
				const error = abs(n * 10n ** BigInt(places) - q * d) * 2n;
				const nearest = error <= abs(d);
				const tieAway = error !== abs(d) || abs(q * d) > abs(n * 10n ** BigInt(places));
				return nearest && tieAway;
			}),
			{ numRuns: 5000 },
		);
	});

	it("rounds as the screen writes a number to fewer places: one rule wherever a value is cut", () => {
		const formats = formatsIn("en-US");
		fc.assert(
			fc.property(exact, fc.integer({ min: 0, max: 6 }), (n, places) => {
				const style = {
					minimumFractionDigits: places,
					maximumFractionDigits: places,
					useGrouping: false,
				};
				// Written from one more place than shown, so every last digit 5 is a tie.
				const text = formatExact(n, places + 1);
				// Decimal text Intl writes exactly; `Writable` types it as a number's text.
				const written = writeStyled(formats, style, text as `${number}`).replace(MINUS, "-");
				return written === formatExact(divideExact(n, 10n, 0) ?? 0n, places);
			}),
			{ numRuns: 2000 },
		);
	});
});

describe("the exact-sum bound", () => {
	// A measure sums c1*x1 + ... + cn*xn per row: at most MAX_EXACT_TERMS terms, coefficients
	// below MAX_COEFFICIENT, operands below OPERAND_LIMIT; a table holds at most 2^63 rows.
	const worstTerm = BigInt(MAX_COEFFICIENT) * OPERAND_LIMIT;
	const worstRow = BigInt(MAX_EXACT_TERMS) * worstTerm;
	const MAX_ROWS = 2n ** 63n;

	it("keeps every sum below 10^70, inside the limit a cell may hold", () => {
		expect(MAX_ROWS * worstRow < 10n ** 70n).toBe(true);
		expect(10n ** 70n < EXACT_LIMIT).toBe(true);
	});

	it("a sum is at most its count times its largest value", () => {
		const value = fc.bigInt({ min: -worstRow, max: worstRow });
		fc.assert(
			fc.property(fc.array(value, { maxLength: 40 }), (values) => {
				const sum = values.reduce((a, b) => a + b, 0n);
				expect(abs(sum) <= BigInt(values.length) * worstRow).toBe(true);
			}),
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
	});

	it("take a row's value as its coefficients times its operands", () => {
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

/**
 * Doubles at the extremes: 1e21 and past, where JavaScript writes an exponent even in
 * `toFixed`, the largest double, the smallest subnormal, and the negatives.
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
