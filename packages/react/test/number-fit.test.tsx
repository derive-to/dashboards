import type { TileAnswer } from "@derive-to/dashboards-core";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ENGLISH, NumberTile } from "../src/index";
import { rule, theme } from "./stylesheet";

// A headline number is never cut: it shrinks with its tile down to the least size still read,
// and past that it is written in its compact form ("$12T"). A digit cut off, or an ellipsis in
// the digits, reads as another number. The choice is the theme's, by the tile's width, so it
// holds on the server's render and costs no render on a resize.

afterEach(cleanup);

const huge = {
	columns: [{ id: "m1", role: "measure", label: "Revenue", type: "decimal", unit: "USD" }],
	rows: [[{ t: "decimal", v: "12345678901234" }]],
	status: "complete",
	receipt: {},
} as unknown as TileAnswer;

/** The headline's whole and compact forms, as drawn. */
function forms() {
	const { container } = render(
		<NumberTile
			answer={huge}
			widget={{ kind: "number", title: "Revenue", queries: {} }}
			locale="en-US"
			messages={ENGLISH}
		/>,
	);
	const value = container.querySelector(".dd-number-value");
	return {
		whole: value?.querySelector(".dd-number-whole")?.textContent,
		compact: value?.querySelector(".dd-number-compact"),
	};
}

describe("a headline in a small tile", () => {
	it("has its compact form beside its whole one, hidden from a screen reader", () => {
		const { whole, compact } = forms();
		expect(whole).toBe("$12,345,678,901,234");
		expect(compact?.textContent).toBe("$12.3T");
		expect(compact?.getAttribute("aria-hidden")).toBe("true");
	});

	it("is shown whole only where it fits at the least size, never cut or wrapped", () => {
		const value = rule(".dd-number-value");
		expect(value).toContain("white-space: nowrap");
		expect(value).not.toMatch(/text-overflow|overflow-wrap/u);
		// Whether the whole form fits is read from the tile's width and the figures it has.
		expect(value).toMatch(/--dd-fits: [^;]*100cqi[^;]*var\(--dd-chars/u);
		// The room a figure needs to fit is that of a figure at the least size the value is set
		// at: the clamp's floor, one token in both, times the width a figure takes for its size.
		const least = "var(--dd-number-least, 14px)";
		const size =
			/font-size: clamp\(\s*(var\([^)]*\)),[^;]*var\(--dd-chars, \d+\) \* (\d*\.?\d+)\)/u.exec(
				value,
			);
		const room = /--dd-fits: [^;]*var\(--dd-chars, \d+\) \* (\d*\.?\d+) \* (var\([^)]*\))/u.exec(
			value,
		);
		expect([size?.[1], room?.[2]]).toEqual([least, least]);
		expect(Number(room?.[1])).toBeCloseTo(Number(size?.[2]), 6);
		expect(theme).toMatch(/\.dd-number-whole \{[^}]*max-width: calc\(var\(--dd-fits\)/u);
		expect(theme).toMatch(
			/\.dd-number-compact \{[^}]*max-width: calc\(\(1px - var\(--dd-fits\)\)/u,
		);
	});
});
