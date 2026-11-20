import { describe, expect, it } from "vitest";
import { groupCrumb } from "../src/drill-crumbs";

/**
 * A step that fixes several fields at once is a row of a tile grouped by two or more. Each
 * field is its own part, with its own value, so a reader's page names each as its field reads:
 * an empty one "No pause months", a number or a flag in its words. Joined into one text on the
 * server, an empty value read "null".
 */
describe("a step over several fields", () => {
	it("lists each field as a part with its own value, an empty one too", () => {
		expect(
			groupCrumb([
				{ label: "Offer type", value: "Discount" },
				{ label: "Coupon", value: "HALF_OFF_1M" },
				{ label: "Pause months", value: null },
			]),
		).toEqual({
			label: "Offer type · Coupon · Pause months",
			value: null,
			kind: "group",
			parts: [
				{ label: "Offer type", value: "Discount", kind: "group" },
				{ label: "Coupon", value: "HALF_OFF_1M", kind: "group" },
				{ label: "Pause months", value: null, kind: "group" },
			],
		});
	});

	it("over one field is that field and its value, with no parts", () => {
		expect(groupCrumb([{ label: "Status", value: "open" }])).toEqual({
			label: "Status",
			value: "open",
			kind: "group",
		});
	});
});
