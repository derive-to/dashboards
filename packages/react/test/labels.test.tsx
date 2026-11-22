import { describe, expect, it } from "vitest";
import { formatCell } from "../src/format";

describe("a labelled column", () => {
	it("shows each id by its label, and an id with none as itself", () => {
		const column = { role: "dimension", type: "string", labels: { p1: "Alpha" } } as const;
		expect(formatCell("p1", column)).toBe("Alpha");
		expect(formatCell("p9", column)).toBe("p9");
	});
});
