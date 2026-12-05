import { describe, expect, it } from "vitest";
import { inSentence } from "../src/builder/labels";

describe("a field's label inside an auto title", () => {
	it("lower-cases a word written as a name and keeps an acronym or its own capitals", () => {
		expect(
			["Assignee name", "CSAT score", "iOS version", "Team › Name"].map((label) =>
				inSentence(label),
			),
		).toEqual(["assignee name", "CSAT score", "iOS version", "team › name"]);
	});
});
