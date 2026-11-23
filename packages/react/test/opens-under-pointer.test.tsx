import type { ResultCell, ResultColumn } from "@derive-to/dashboards-core";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ENGLISH } from "../src/messages";
import { TableTile } from "../src/renderers/index";
import { media, rule } from "./stylesheet";

// A figure that opens what is behind it says so under the pointer, as a link does: it is
// underlined. A headline number, the line under it and a table cell's number say it one way,
// so a reader who has found one knows the others.

describe("a figure that opens", () => {
	const hovered = media("(hover: hover)").join("\n").replaceAll(/\s+/gu, " ");
	const from = hovered.indexOf(".dd-number-value[data-drill]:hover >");
	const said = from === -1 ? "" : hovered.slice(from, hovered.indexOf("}", from));

	it("is underlined under the pointer: a headline number in either of its writings, the line under it, and the value of a table's cell", () => {
		expect(said).toContain(
			".dd-number-value[data-drill]:hover > :is(.dd-number-whole, .dd-number-compact),",
		);
		expect(said).toContain(".dd-number-before[data-drill]:hover,");
		expect(said).toContain(
			".dd-cell-mark:hover :is(.dd-table-value, .dd-table-bar-value, .dd-table-text) {",
		);
		expect(said).toContain("text-decoration-line: underline;");
	});

	// A touch has no pointer to move away: an underline said on `:hover` alone would stay under
	// the last figure touched.
	it("says it only where a pointer hovers", () => {
		const cell = ".dd-cell-mark:hover :is(.dd-table-value, .dd-table-bar-value, .dd-table-text)";
		expect([rule(cell), rule(".dd-number-before[data-drill]:hover")]).toEqual(["", ""]);
	});
});

describe("a table cell that opens", () => {
	const columns: ResultColumn[] = [
		{ id: "d1", role: "dimension", label: "Offer", type: "string" },
		{ id: "m1", role: "measure", label: "Shown", type: "int", additive: true },
		{ id: "m2", role: "measure", label: "Accepted", type: "int", additive: true },
	];
	const rows: ResultCell[][] = [
		["Discount", 200, 58],
		["Pause", 100, 10],
	];
	/** A drill that opens each value by its column. */
	const opens = {
		props: (_row: unknown, entry?: string) =>
			entry === undefined ? undefined : { "data-drill": "", "aria-label": `open ${entry}` },
	};

	afterEach(cleanup);

	// The theme underlines the value alone, so each is an element of its own in the cell's
	// button: a number written plain, and a number beside its bar.
	it("holds its value in an element of its own, plain or beside a bar", () => {
		render(
			<TableTile
				answer={{ columns, rows } as never}
				widget={{ kind: "table", queries: {}, display: { bars: ["m2"] } } as never}
				messages={ENGLISH}
				locale="en-US"
				drill={opens as never}
			/>,
		);
		const [plain] = screen.getAllByRole("button", { name: "open m1" });
		const [barred] = screen.getAllByRole("button", { name: "open m2" });
		expect(plain?.querySelector(".dd-table-value")?.textContent).toBe("200");
		expect(barred?.querySelector(".dd-table-bar-value")?.textContent).toBe("58");
	});
});
