import { describe, expect, it } from "vitest";
import { board, media, rule, theme } from "./stylesheet";

// How a dashboard is drawn, as the stylesheet says it: the sheet, a row's height, a number's
// size, a chart's tile and the header's controls. An editor arranges the page a reader gets, so
// none of it turns on whether the dashboard is being edited.

describe("a dashboard", () => {
	// The sheet's ground is the surface and each cell rules its own edge, so a place the layout
	// leaves without a tile is bare sheet, never a block in the rule's colour.
	it("joins its tiles as one sheet where the host has not asked for cards, read and edited", () => {
		const sheet = '.dd-dashboard[data-tiles="sheet"] .dd-grid';
		expect(rule(sheet)).toMatch(/gap: 1px;\s+background: var\(--dd-surface\);/u);
		expect(rule(`${sheet} .dd-cell`)).toContain("box-shadow: 0 0 0 1px var(--dd-line);");
		expect(rule(`${sheet} .dd-tile`)).toMatch(/border: 0;\s+border-radius: 0;/u);
	});

	it("is drawn by no rule that asks whether it is being read", () => {
		expect(theme).not.toContain('data-editing="false"');
	});

	it("says a mark, a highlight and a drag inside a tile's edge on a sheet, where a tile has no border", () => {
		const cell = '.dd-dashboard[data-tiles="sheet"] .dd-grid .dd-cell';
		expect(rule(`${cell}[data-mark="new"] .dd-tile`)).toContain("inset 0 0 0 1px var(--dd-good)");
		expect(rule(`${cell}[data-lit="true"] .dd-tile`)).toContain("inset 0 0 0 3px var(--dd-accent)");
		expect(rule(`${cell}[data-moving="true"] .dd-tile`)).toContain("0 0 0 2px var(--dd-accent)");
	});
});

describe("a row's height", () => {
	const wide = board("(min-width: 721px)").join("");

	it("comes from its tiles: each asks for the rows it was given, whatever is in it", () => {
		expect(rule(".dd-grid")).toContain("grid-auto-rows: auto;");
		const cell = wide.slice(wide.indexOf(".dd-dashboard .dd-cell {"));
		const asked = cell.slice(0, cell.indexOf("}")).replaceAll(/\s+/gu, " ");
		expect(asked).toContain("contain: size;");
		// Its height spans the rows its tile takes and the gaps between them, however the theme
		// tunes a row or a gap: rows × (track + between) − between.
		expect(asked).toMatch(
			/min-height: calc\( ?var\(--dd-at-rows(?:, [^)]*)?\) \* \( ?var\(--dd-track\) \+ var\(--dd-between\) ?\) - var\(--dd-between\) ?\);/u,
		);
	});

	// A removed number's place was drawn two grid rows tall, taller than the numbers beside it,
	// so removing one made its whole row jump.
	it("is never asked for by what stands in a removed tile's place, or in a gap", () => {
		expect(theme).not.toMatch(/\.dd-(ghost|gap|drop)[^{]*\{[^}]*min-height: calc/u);
	});

	it("lets a number ask only for its own lines, with a floor so its row does not jump when it loads", () => {
		const number = wide.slice(wide.indexOf('.dd-dashboard .dd-cell[data-kind="number"] {'));
		expect(number.slice(0, number.indexOf("}"))).toMatch(/contain: none;\s+min-height: \d+px;/u);
	});

	it("is held while a tile is dragged: every tile fills its rows and asks for no height of its own", () => {
		const held = ".dd-dashboard .dd-grid[data-arranging] .dd-cell {";
		const cell = wide.slice(wide.indexOf(held));
		expect(wide).toContain(held);
		expect(cell.slice(0, cell.indexOf("}"))).toContain("min-height: 0;");
	});

	it("is never the grid's own: no rule gives every row one height", () => {
		expect(theme).not.toMatch(/grid-auto-rows: (?!auto)/u);
	});
});

describe("the edit bar", () => {
	// It stays in view at the top of a wide page (`top: 0`). Pinned to the bottom of a phone's
	// screen it kept that top too, and so stretched over the whole screen: an editor on a phone
	// saw a blank page with the bar's buttons in the middle of it.
	it("is pinned to the bottom of a phone's screen and let go of its top", () => {
		expect(rule(".dd-draft-bar")).toMatch(/position: sticky;\s+top: 0;/u);
		const phone = media("(max-width: 720px)").join("");
		const bar = phone.slice(phone.indexOf(".dd-draft-bar {"));
		const pinned = bar.slice(0, bar.indexOf("}")).replaceAll(/\s+/gu, " ");
		expect(pinned).toContain("position: fixed;");
		expect(pinned).toContain("top: auto;");
		expect(pinned).toContain("bottom: 0;");
	});
});

describe("a tile's title while editing on a phone", () => {
	// Its five buttons (CSV, up, down, Edit, Remove) left "Lifetime boosted…" of a title.
	it("has a line of its own, over the tile's buttons", () => {
		const phone = media("(max-width: 720px)").join("");
		const title = phone.slice(phone.indexOf('.dd-dashboard[data-editing="true"] .dd-tile-title {'));
		expect(title.slice(0, title.indexOf("}"))).toContain("flex-basis: 100%;");
	});
});

describe("a chart's tile", () => {
	it("cannot scroll, so it is never left scrolled by a hair with an axis cut", () => {
		expect(rule(".dd-tile-body:has(.dd-chart)")).toContain("overflow: clip;");
	});
});

/** A filter bar that shows filters of its own beside the dates, or is a phone's: it has its own row. */
const OWN_ROW = ":is([data-narrow], :has(.dd-fb-unset, .dd-fb-chip:not([data-dates])))";

describe("the header's controls", () => {
	it("move as one: the filter bar gives way inside the group and the buttons stay on its line", () => {
		expect(rule(".dd-header-controls")).not.toContain("flex-wrap");
		expect(rule(".dd-header-controls > .dd-fb-bar")).toMatch(/flex: 0 1 auto;\s+min-width: 0;/u);
	});

	it("give the filters a row of their own, from the left, where there are more than the dates and Filter", () => {
		// Beside the title, a chip that grew pushed the bar under it and the page down with it.
		const bar = theme.slice(theme.indexOf(`> .dd-fb-bar${OWN_ROW} {`));
		expect(bar.slice(0, bar.indexOf("}"))).toMatch(
			/order: 3;\s+flex: 1 1 100%;\s+min-width: 0;\s+justify-content: flex-start;/u,
		);
		// The group gives its row up, so the buttons stay beside the title.
		expect(theme).toMatch(
			/\.dd-header-controls:has\(\s+> \.dd-fb-bar\[data-narrow\],\s+> \.dd-fb-bar \.dd-fb-unset,\s+> \.dd-fb-bar \.dd-fb-chip:not\(\[data-dates\]\)\s+\) \{\s+display: contents;/u,
		);
	});

	it("start from the left wherever they have no room beside the title", () => {
		expect(rule(".dd-header-row")).toContain("justify-content: space-between;");
		expect(rule(".dd-header-controls")).not.toContain("margin-inline-start: auto");
	});

	it("are one height: a button is as tall as a filter's chip", () => {
		// 18 of line, 6 of padding above and below, a pixel of edge above and below: 32.
		expect(rule(".dd-button")).toMatch(/line-height: 18px;\s+padding: 6px 12px;/u);
		expect(rule(".dd-button")).toContain("border: 1px solid var(--dd-line);");
		expect(rule(".dd-fb")).toContain("--dd-fb-height: var(--dd-control);");
		expect(theme).toContain("--dd-control: 32px;");
	});

	it("draw a quiet button as its word alone, on whatever it stands on", () => {
		expect(rule(".dd-button.dd-quiet")).toMatch(
			/border-color: transparent;\s+background: transparent;/u,
		);
	});
});

describe("a tile's dates", () => {
	it("stand tight under its title, with the title's room over the body under them", () => {
		const tile = '.dd-tile:not([data-kind="number"])';
		expect(rule(`${tile} > .dd-tile-header:has(+ .dd-tile-span)`)).toContain("margin-bottom: 2px;");
		expect(rule(`${tile} > .dd-tile-span`)).toContain("margin-bottom: 12px;");
	});
});

describe("a table in a tile", () => {
	it("starts its first words under the tile's title: its body reaches a cell's padding into the tile's", () => {
		expect(rule('.dd-tile-body:has(> .dd-table:not([data-layout="cards"]))')).toContain(
			"margin-inline: calc(-1 * var(--dd-table-pad-x));",
		);
	});

	it("ends a number's heading where its numbers end: the sort arrow stands before the name", () => {
		expect(rule('.dd-table th[data-numeric="true"] .dd-table-sort')).toContain(
			"flex-direction: row-reverse;",
		);
	});

	it("offers its other rows in a quiet line at the rows' own edge, not a boxed button in their middle", () => {
		expect(rule(".dd-table tbody .dd-table-more-row > td")).toContain("text-align: start;");
		expect(rule(".dd-table .dd-table-more")).toMatch(/border: 0;[\s\S]*color: var\(--dd-muted\);/u);
	});

	it("says nothing faintly: an empty cell's dash is half the quiet ink", () => {
		expect(rule('.dd-table [data-empty="true"]')).toContain(
			"color: var(--dd-empty-ink, color-mix(in srgb, var(--dd-muted) 50%, transparent));",
		);
	});
});

describe("a number's change that is neither for the better nor the worse", () => {
	it("has its arrow in the quiet ink, so it is no third verdict beside a green one and a red one", () => {
		expect(rule(".dd-number-way:not([data-better])")).toContain("color: var(--dd-muted);");
	});
});

describe("a tile waiting for its first answer", () => {
	it("holds its place with shapes of what is coming, a number's figure and its line for a number", () => {
		const waiting = ".dd-tile-state[data-waiting]";
		expect(rule(waiting)).toMatch(
			/min-block-size: 62px;[\s\S]*linear-gradient\(var\(--dd-shape\)/u,
		);
		expect(rule(`.dd-tile[data-kind="number"] ${waiting}`)).toContain("32px no-repeat");
	});

	it("draws a chart's shape with no slope, bars of one height and a ring for parts", () => {
		const waiting = ".dd-tile-state[data-waiting]";
		const overTime = rule(`:is(.dd-tile[data-kind="line"], .dd-tile[data-kind="area"]) ${waiting}`);
		expect(overTime).toContain("100% 8px no-repeat");
		expect(
			rule(`:is(.dd-tile[data-kind="bar"], .dd-tile[data-kind="column"]) ${waiting}`),
		).toContain("repeating-linear-gradient");
		expect(rule(`.dd-tile[data-kind="parts"] ${waiting}`)).toContain("radial-gradient");
	});
});

describe("a tile that could not be read", () => {
	it("keeps what failed and the way to ask again together", () => {
		expect(rule(".dd-tile-state.dd-tile-error:has(> .dd-button)")).toMatch(
			/flex-direction: column;[\s\S]*justify-content: center;[\s\S]*gap: 10px;/u,
		);
	});
});

describe("a tile while its dashboard is edited", () => {
	it("shows its grip and its corner while the pointer or the keyboard is on it, where a pointer hovers", () => {
		const hovering = media("(hover: hover)").join("");
		expect(hovering).toMatch(
			/\.dd-cell:not\(:hover, :focus-within, \[data-moving="true"\]\)\s+:is\(\.dd-move, \.dd-resize\) \{\s+opacity: 0;/u,
		);
	});

	it("draws Remove unlike the Edit beside it: a word with no box until the pointer is on it", () => {
		expect(rule(".dd-tile-rows.dd-tile-remove")).toContain("border-color: transparent;");
	});
});

describe("the dashboard's title while it is edited", () => {
	it("is the size it is read at", () => {
		const fontSize = "font-size: clamp(26px, 3.5cqi, 38px);";
		expect(rule(".dd-title")).toContain(fontSize);
		expect(rule(".dd-title-input")).toContain(fontSize);
	});
});

/** Every `:has(` in the stylesheet with what its brackets hold. */
function hasArguments(css: string): string[] {
	const found: string[] = [];
	for (let at = css.indexOf(":has("); at !== -1; at = css.indexOf(":has(", at + 1)) {
		let depth = 1;
		let end = at + 5;
		while (depth > 0 && end < css.length) {
			depth += Number(css[end] === "(") - Number(css[end] === ")");
			end += 1;
		}
		found.push(css.slice(at + 5, end - 1));
	}
	return found;
}

describe("the stylesheet's selectors", () => {
	// A browser drops the whole rule of a selector it cannot read, and says nothing.
	it("never ask `:has()` inside `:has()`, which no browser reads", () => {
		expect(hasArguments(theme).filter((inside) => inside.includes(":has("))).toEqual([]);
	});
});

it.each([
	".dd-button.dd-primary",
	".dd-fb-primary",
	".dd-fb-day[data-edge]",
	".dd-fb-check[data-single][data-on]::after",
	".dd-fb-check[data-on]::after",
])("%s draws its text or mark even when the host makes the page transparent", (selector) => {
	expect(rule(selector)).toContain("var(--dd-on-primary, var(--dd-surface))");
});
