import { describe, expect, it } from "vitest";
import { formatCell } from "../src/format";
import { ENGLISH } from "../src/messages";

// How core writes a number is core's (`core/test/number-text.test.ts`); here, the viewer's words.

describe("formatCell", () => {
	it("names a mark and a missing number in the viewer's words, English by default", () => {
		expect(formatCell({ mark: "other" })).toBe("Other");
		expect(formatCell({ mark: "all" })).toBe("Total");
		expect(formatCell(null)).toBe("–");
		const messages = { ...ENGLISH, other: "Autres", total: "Total général", noValue: "n/a" };
		expect(formatCell({ mark: "other" }, undefined, { messages })).toBe("Autres");
		expect(formatCell({ mark: "all" }, undefined, { messages })).toBe("Total général");
		expect(formatCell(null, undefined, { messages })).toBe("n/a");
	});
});
