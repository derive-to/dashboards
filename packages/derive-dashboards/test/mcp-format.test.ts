import { describe, expect, it } from "vitest";
import { table } from "../src/mcp/format";

describe("an agent's table", () => {
	it("reads percents and durations as people do, and keeps other numbers as their digits", () => {
		const text = table(
			["Rate", "Share", "Wait", "Deals"],
			[
				[
					{ t: "decimal", v: "0.642857" },
					{ t: "decimal", v: "42.857143" },
					302_400,
					{ t: "int", v: "11" },
				],
			],
			[
				{ id: "m1", label: "Rate", type: "decimal", format: "percent", fraction: true },
				{ id: "c1", label: "Share", type: "decimal", format: "percent" },
				{ id: "m2", label: "Wait", type: "float", format: "duration" },
				{ id: "m3", label: "Deals", type: "int" },
			],
		);
		expect(text.split("\n")[2]).toBe("| 64.3% | 42.9% | 3.5 d | 11 |");
	});
});
