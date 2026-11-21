import { describe, expect, it } from "vitest";
import { groupCrumb, selectionOf } from "../src/drill-crumbs";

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

/**
 * A selection is one crumb, and a crumb's parts are one level deep (the answer's schema says
 * so, and a page reads them so). A step over several fields within a selection of several steps
 * gives its fields as the selection's own parts, never parts inside a part.
 */
describe("a selection's breadcrumb", () => {
	const fields = groupCrumb([
		{ label: "Offer type", value: "Discount" },
		{ label: "Pause months", value: null },
	]);
	const search = { label: "Coupon", value: "half", kind: "search" } as const;

	it("of one step over several fields is that step's crumb", () => {
		expect(selectionOf([fields])).toEqual(fields);
	});

	it("of a step over several fields and another step lists every field and step at one level", () => {
		const crumb = selectionOf([fields, search]);
		expect(crumb.parts).toEqual([
			{ label: "Offer type", value: "Discount", kind: "group" },
			{ label: "Pause months", value: null, kind: "group" },
			search,
		]);
		expect(crumb.parts?.some((part) => part.parts !== undefined)).toBe(false);
	});

	it("of one field narrowed by a search is that field, with both as its parts", () => {
		const status = { label: "Status", value: "open", kind: "group" } as const;
		expect(selectionOf([status, search])).toEqual({ ...status, parts: [status, search] });
	});

	it("of no step is the whole tile", () => {
		expect(selectionOf([])).toEqual({ label: "", value: null, kind: "total" });
	});
});
