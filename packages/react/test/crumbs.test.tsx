import { describe, expect, it } from "vitest";
import { crumbText } from "../src/drill/Header";
import { ENGLISH } from "../src/messages";

const format = { locale: "en-US", messages: ENGLISH } as Parameters<typeof crumbText>[1];

describe("a breadcrumb step for the whole of a tile", () => {
	it("reads as the total, or as the period before, never as an empty value", () => {
		expect(crumbText({ label: "", value: null, kind: "total" }, format, "UTC")).toBe("Total");
		expect(
			crumbText({ label: "", value: null, kind: "total", previous: true }, format, "UTC"),
		).toBe("The period before");
		expect(crumbText({ label: "Assignee", value: null, kind: "group" }, format, "UTC")).toBe(
			"No assignee",
		);
	});
});
