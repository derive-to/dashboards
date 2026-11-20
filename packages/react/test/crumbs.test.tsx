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

describe("a breadcrumb step over several fields", () => {
	it("names each field's value as that field reads, an empty one by its field and never as null", () => {
		const part = (label: string, value: string | number | null) =>
			({ label, value, kind: "group" }) as const;
		expect(
			crumbText(
				{
					label: "Offer type · Coupon · Pause months",
					value: null,
					kind: "group",
					parts: [
						part("Offer type", "Discount"),
						part("Coupon", "HALF_OFF_1M"),
						part("Pause months", null),
					],
				},
				format,
				"UTC",
			),
		).toBe("Discount · HALF_OFF_1M · No pause months");
	});
});

describe("a count, wherever it shows", () => {
	it("reads in full up to 10,000, and as 10,000+ past it", () => {
		expect(countText({ t: "int", v: "9876" }, format)).toBe("9,876");
		expect(countText({ t: "int", v: "123456" }, format)).toBe("10,000+");
	});
});
