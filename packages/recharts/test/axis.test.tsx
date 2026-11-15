import { describe, expect, it } from "vitest";
import { percentTicks } from "../src/axis";

describe("a percent axis", () => {
	it("ticks on round steps just past the data", () => {
		expect(percentTicks(0.25, 1)).toEqual([0, 0.05, 0.1, 0.15, 0.2, 0.25]);
		expect(percentTicks(0.43, 1)).toEqual([0, 0.1, 0.2, 0.3, 0.4, 0.5]);
		expect(percentTicks(1, 1)).toEqual([0, 0.2, 0.4, 0.6, 0.8, 1]);
	});
	it("reaches 100% when every value is zero, in points or fractions", () => {
		expect(percentTicks(0, 1)).toEqual([0, 0.2, 0.4, 0.6, 0.8, 1]);
		expect(percentTicks(0, 100)).toEqual([0, 20, 40, 60, 80, 100]);
	});
});
