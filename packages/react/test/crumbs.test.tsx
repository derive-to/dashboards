import { describe, expect, it } from "vitest";
import { countText } from "../src/drill/counts";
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

describe("a breadcrumb step for a week", () => {
	const week = {
		label: "Week",
		value: "2026-11-09T00:00:00Z",
		kind: "time",
		grain: "week",
	} as const;
	const bucket = { from: "2026-11-09T00:00:00Z", to: "2026-11-16T00:00:00Z" };
	it("says so far while it is still running, as the chart names it", () => {
		expect(crumbText({ ...week, bucket }, format, "UTC")).toBe("Week of Nov 9");
		expect(
			crumbText(
				{ ...week, bucket: { ...bucket, to: "2026-11-12T00:00:00Z", partial: "end" } },
				format,
				"UTC",
			),
		).toBe("Week of Nov 9 (so far)");
	});
});

describe("a count, wherever it shows", () => {
	it("reads in full up to 10,000, and as 10,000+ past it", () => {
		expect(countText({ t: "int", v: "9876" }, format)).toBe("9,876");
		expect(countText({ t: "int", v: "123456" }, format)).toBe("10,000+");
	});
});
