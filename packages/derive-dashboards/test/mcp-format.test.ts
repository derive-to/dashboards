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
				{
					role: "measure",
					id: "m1",
					label: "Rate",
					type: "decimal",
					format: "percent",
					fraction: true,
				},
				{ role: "calc", id: "c1", label: "Share", type: "decimal", format: "percent" },
				{ role: "measure", id: "m2", label: "Wait", type: "float", format: "duration" },
				{ role: "measure", id: "m3", label: "Deals", type: "int" },
			],
		);
		expect(text.split("\n")[2]).toBe("| 64.29% | 42.86% | 3.5 d | 11 |");
	});
});

describe("a comparison's period", () => {
	it("reads as days, with the minute only when it is not midnight, and a missing value says so", async () => {
		const { instantText } = await import("../src/mcp/format");
		expect(instantText("2026-05-21T00:00:00.000000Z")).toBe("2026-05-21");
		expect(instantText("2026-08-18T21:12:00.000000Z")).toBe("2026-08-18 21:12 UTC");
		expect(table(["Rate"], [[null]]).split("\n")[2]).toBe("| none |");
	});
});
