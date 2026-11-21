import { LIBRARY_WIDGET_KINDS } from "@derive-to/dashboards-core";
import { BUILTIN_RENDERERS } from "@derive-to/dashboards-react";
import { describe, expect, it } from "vitest";
import { CHARTS_RENDERERS } from "../src/renderers";

// The kinds the server lets a code dashboard use (`LIBRARY_WIDGET_KINDS`) are exactly the kinds
// the library's renderers draw: a kind the server takes that no kit draws would reach the page
// as "no renderer", and a kind a kit draws that the server refuses could never be placed.
describe("the library's widget kinds", () => {
	it("are exactly the kinds the built-in tiles and the chart kit draw", () => {
		// A kind both draw is one kind: the chart kit's number is the built-in one with the
		// course of its value beside it.
		const drawn = new Set([...Object.keys(BUILTIN_RENDERERS), ...Object.keys(CHARTS_RENDERERS)]);
		expect([...drawn].toSorted()).toEqual([...LIBRARY_WIDGET_KINDS].toSorted());
	});
});
