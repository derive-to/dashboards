import { describe, expect, it } from "vitest";
import { media, rule, theme } from "./stylesheet";

// How a dashboard that is read is drawn, as the stylesheet says it: the sheet, a row's height,
// a number's size, a chart's tile and the header's controls.

describe("a dashboard that is read", () => {
	// The sheet's ground is the surface and each cell rules its own edge, so a place the layout
	// leaves without a tile is bare sheet, never a block in the rule's colour.
	it("joins its tiles as one sheet only where the host has not asked for cards, and never while editing", () => {
		const sheet = '.dd-dashboard[data-editing="false"][data-tiles="sheet"] .dd-grid';
		expect(rule(sheet)).toMatch(/gap: 1px;\s+background: var\(--dd-surface\);/u);
		expect(rule(`${sheet} .dd-cell`)).toContain("box-shadow: 0 0 0 1px var(--dd-line);");
		expect(rule(`${sheet} .dd-tile`)).toMatch(/border: 0;\s+border-radius: 0;/u);
		expect(rule('.dd-dashboard[data-editing="false"] .dd-grid')).toBe("");
	});
});

describe("a row's height while a dashboard is read", () => {
	const wide = media("(min-width: 721px)").join("");
	const reading = '.dd-dashboard[data-editing="false"]';

	it("comes from its tiles: each asks for the rows it was given, whatever is in it", () => {
		expect(wide).toMatch(/\.dd-grid \{\s+grid-auto-rows: auto;/u);
		const cell = wide.slice(wide.indexOf(`${reading} .dd-cell {`));
		const asked = cell.slice(0, cell.indexOf("}")).replaceAll(/\s+/gu, " ");
		expect(asked).toContain("contain: size;");
		expect(asked).toContain(
			"min-height: calc( var(--dd-at-rows, 1) * (var(--dd-track) + var(--dd-between)) - var(--dd-between) );",
		);
	});

	it("lets a number ask only for its own lines, with a floor so its row does not jump when it loads", () => {
		const number = wide.slice(wide.indexOf(`${reading} .dd-cell[data-kind="number"] {`));
		expect(number.slice(0, number.indexOf("}"))).toMatch(/contain: none;\s+min-height: \d+px;/u);
	});

	it("is the grid's own while editing, where a drag is measured in rows", () => {
		expect(rule(".dd-grid")).toContain("grid-auto-rows: var(--dd-track);");
		expect(theme).not.toMatch(/data-editing="true"\][^{]*\{[^}]*grid-auto-rows/u);
	});
});

describe("a number tile's large value", () => {
	it("is sized by its tile's width and its own length, and goes onto a second line before it is ever cut", () => {
		expect(rule(".dd-number-value")).toContain(
			"font-size: clamp(14px, min(16cqi, calc(100cqi / (var(--dd-chars, 8) * 0.6))), 38px);",
		);
		expect(rule(".dd-number-value")).toContain("overflow-wrap: anywhere;");
		expect(rule(".dd-number-value")).not.toMatch(
			/text-overflow|white-space: nowrap|overflow: hidden/u,
		);
	});
});

describe("a chart's tile", () => {
	it("cannot scroll, so it is never left scrolled by a hair with an axis cut", () => {
		expect(rule(".dd-tile-body:has(.dd-chart)")).toContain("overflow: clip;");
	});
});

describe("the header's controls", () => {
	it("move as one: the filter bar gives way inside the group and the buttons stay on its line", () => {
		expect(rule(".dd-header-controls")).not.toContain("flex-wrap");
		expect(rule(".dd-header-controls > .dd-fb-bar")).toMatch(/flex: 0 1 auto;\s+min-width: 0;/u);
	});
});
