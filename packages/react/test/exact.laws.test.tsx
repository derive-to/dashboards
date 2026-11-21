import { describe, expect, it } from "vitest";
import { compareExact, exactDifference } from "../src/renderers/exact";
import { decimalText, seeded } from "./generate";

// Law: the browser's arithmetic on exact decimals is exact. A number tile's change against the
// period before, and the order a table sorts amounts in, equal a subtraction worked here by hand
// on the digits (BigInt over the text with its point taken out), on every generated pair, so
// neither can drift from the exact answer.

const CASES = 2000;
const placesOf = (text: string) => text.split(".")[1]?.length ?? 0;

/** A decimal's digits as a whole number of units at `scale` places: its point taken out, zeros put on. */
const unitsAt = (text: string, scale: number) =>
	BigInt(text.replace(".", "") + "0".repeat(scale - placesOf(text)));

/** A whole number of units written back with `scale` places. */
function written(units: bigint, scale: number): string {
	const digits = units.toString().padStart(scale + 1, "0");
	return scale === 0 ? digits : `${digits.slice(0, -scale)}.${digits.slice(-scale)}`;
}

/** a − b by hand: units at the longer scale, subtracted; its sign, and its size as text. */
function difference(a: string, b: string) {
	const scale = Math.max(placesOf(a), placesOf(b));
	const d = unitsAt(a, scale) - unitsAt(b, scale);
	const sign = Number(d > 0n) - Number(d < 0n);
	return { sign, size: written(d < 0n ? -d : d, scale) };
}

describe("exact arithmetic in the browser", () => {
	const random = seeded(20261120);
	const pairs = Array.from({ length: CASES }, () => [decimalText(random), decimalText(random)]);

	it("a change is the exact subtraction, its sign and its size", () => {
		for (const [a = "0", b = "0"] of pairs) {
			const { sign, size } = difference(a, b);
			expect(exactDifference(a, b, "decimal"), `${a} − ${b}`).toEqual({
				sign,
				size: { t: "decimal", v: size },
			});
		}
	});

	it("two amounts compare as the exact subtraction signs them", () => {
		for (const [a = "0", b = "0"] of pairs) {
			expect(compareExact(a, b), `${a} vs ${b}`).toBe(difference(a, b).sign);
		}
	});

	it("text that is not plain decimal is refused, never read as zero", () => {
		for (const text of ["1e3", "", "12.", "abc"]) {
			expect(() => compareExact(text, "0")).toThrow(TypeError);
			expect(() => exactDifference("0", text, "decimal")).toThrow(TypeError);
		}
	});
});
