import { formatExact, parseExact } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { compareExact, exactDifference } from "../src/renderers/exact";
import { decimalText, seeded } from "./generate";

// Law: the browser's exact arithmetic is core's. A number tile's change against the period
// before, and the order a table sorts amounts in, are core's exact subtraction (`exact/text.ts`,
// read and written by `parseExact` and `formatExact`) on every generated pair of decimals, so
// the two can never drift apart.

const CASES = 2000;
const placesOf = (text: string) => text.split(".")[1]?.length ?? 0;

/** a − b by core: minor units at the longer scale, subtracted. */
function coreDifference(a: string, b: string) {
	const scale = Math.max(placesOf(a), placesOf(b));
	const d = (parseExact(a, scale) ?? 0n) - (parseExact(b, scale) ?? 0n);
	return { d, scale };
}

describe("exact arithmetic in the browser is core's", () => {
	const random = seeded(20261120);
	const pairs = Array.from({ length: CASES }, () => [decimalText(random), decimalText(random)]);

	it("a change is core's exact subtraction, its sign and its size", () => {
		for (const [a = "0", b = "0"] of pairs) {
			const { d, scale } = coreDifference(a, b);
			const sign = d === 0n ? 0 : d > 0n ? 1 : -1;
			const size = formatExact(d < 0n ? -d : d, scale);
			expect(exactDifference(a, b, "decimal"), `${a} − ${b}`).toEqual({
				sign,
				size: { t: "decimal", v: size },
			});
		}
	});

	it("two amounts compare as core's subtraction signs them", () => {
		for (const [a = "0", b = "0"] of pairs) {
			const { d } = coreDifference(a, b);
			expect(compareExact(a, b), `${a} vs ${b}`).toBe(d === 0n ? 0 : d > 0n ? 1 : -1);
		}
	});

	it("an amount past 2^53 that moved by one moved by one", () => {
		expect(exactDifference("9007199254740993", "9007199254740992", "int")).toEqual({
			sign: 1,
			size: { t: "int", v: "1" },
		});
	});
});
