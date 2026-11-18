import { Big } from "big.js";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { formatExact, parseExact } from "../src/index";

// Exact values are written as decimal text, and read back, with whole numbers and text alone,
// so a browser that reads a cell needs no decimal library. The decimal library is the oracle:
// these laws hold the two forms to its own writing and reading of the same numbers.

/** The decimal library's own text for minor units at a scale. */
const byLibrary = (value: bigint, scale: number) =>
	new Big(value.toString()).div(new Big(10).pow(scale)).toFixed(scale);

/** The decimal library's own reading of a decimal text as minor units; none when it is not whole. */
function readByLibrary(text: string, scale: number): bigint | undefined {
	const units = new Big(text).times(new Big(10).pow(scale));
	return units.eq(units.round(0, 0)) ? BigInt(units.toFixed(0)) : undefined;
}

const scales = fc.integer({ min: 0, max: 12 });
const units = fc.bigInt({ min: -(10n ** 40n), max: 10n ** 40n });
/** Decimal text as a database prints it: a sign, digits with leading zeros or none, a fraction or none. */
const decimals = fc
	.tuple(
		fc.boolean(),
		fc.stringMatching(/^\d{1,30}$/u),
		fc.option(fc.stringMatching(/^\d{1,14}$/u), { nil: undefined }),
	)
	.map(
		([minus, whole, fraction]) =>
			`${minus ? "-" : ""}${whole}${fraction === undefined ? "" : `.${fraction}`}`,
	);

describe("an exact value as decimal text", () => {
	it("is written as the decimal library writes it, at every scale", () => {
		fc.assert(
			fc.property(units, scales, (value, scale) => {
				expect(formatExact(value, scale)).toBe(byLibrary(value, scale));
			}),
		);
	});

	it("is read as the decimal library reads it, and not at all where it has places past the scale", () => {
		fc.assert(
			fc.property(decimals, scales, (text, scale) => {
				expect(parseExact(text, scale)).toBe(readByLibrary(text, scale));
			}),
		);
	});

	it("comes back as it was written", () => {
		fc.assert(
			fc.property(units, scales, (value, scale) => {
				expect(parseExact(formatExact(value, scale), scale)).toBe(value);
			}),
		);
	});

	it.each([
		["12.50", 1, 125n],
		["12.55", 1, undefined],
		["-0.05", 2, -5n],
		["007.5", 2, 750n],
		["-0", 2, 0n],
		["1e3", 2, undefined],
		[".5", 2, undefined],
		["5.", 2, undefined],
	])("reads %s at scale %i", (text, scale, expected) => {
		expect(parseExact(text, scale)).toBe(expected);
	});
});
