import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { type Declared, declarations, theme } from "./stylesheet";

// The look is a few numbers and a few rules, and every part draws from them: no part has a
// corner, a weight, a shadow or a way of saying "chosen" of its own. These laws read every
// declaration of the theme, and of the chart kit's sheet that goes with it, so a part added
// later is held to the same few.

// The chart kit's stylesheet sits in its own package; the theme styles what it draws.
const charts = readFileSync(join(process.cwd(), "..", "charts-react", "chart.css"), "utf8");
const all = [...declarations(theme), ...declarations(charts)];
const of = (property: string) => all.filter((d) => d.property === property);
const said = (d: Declared) => `${d.selector} { ${d.property}: ${d.value} }`;
const sayAll = (found: readonly Declared[]) => found.map((d) => said(d));

// ── Corners ──────────────────────────────────────────────────────────────────
// A tile's, a control's, what sits inside a control, and the smallest things; a circle, a
// square, a parent's; a sheet from the foot of a phone's screen, rounded at its top as a tile
// is; the filter bar's own name for a control's, and one pixel inside it; and the tooltip's,
// which the theme sets to a control's.
const CORNERS = new Set([
	"var(--dd-radius)",
	"var(--dd-radius-control)",
	"var(--dd-radius-small)",
	"var(--dd-radius-mark)",
	"50%",
	"0",
	"inherit",
	"var(--dd-radius) var(--dd-radius) 0 0",
	"var(--dd-radius-mark) var(--dd-radius-mark) 0 0",
	"var(--dd-fb-radius)",
	"calc(var(--dd-fb-radius) - 1px)",
	"var(--dd-tooltip-radius, 5px)",
]);
/** A swatch is 2px, as the chart kit draws one. */
const isSwatch = (d: Declared) => d.value === "2px" && /swatch|::before/u.test(d.selector);
const cornersOffTheScale = of("border-radius").filter((d) => !CORNERS.has(d.value) && !isSwatch(d));
const pills = of("border-radius").filter((d) => /999|100vmax/u.test(d.value));

// ── Shadows ──────────────────────────────────────────────────────────────────
// The theme's shadow by any of its names; the chart kit's tooltip names one of its own to fall
// back on where the theme is not loaded.
const SHADOW = /^var\(\s*--dd-(?:pop|card|fb)-shadow\b/u;
const COLOR = /(?:rgb|var|color-mix)\([^()]*(?:\([^()]*\)[^()]*)*\)/gu;
/** The lengths of one layer of a shadow, in pixels: across, down, blur, spread. */
const lengths = (layer: string) =>
	layer
		.replaceAll(COLOR, "")
		.split(" ")
		.filter((word) => /^-?[\d.]+(?:px)?$/u.test(word))
		.map((word) => Number(word.replace("px", "")));
/** A ring or an edge is drawn with a shadow that has no blur, and is no shadow at all. */
const isBlurred = (layer: string) => (lengths(layer)[2] ?? 0) !== 0;
/** A shadow's layers: its commas, but not the ones inside a colour. */
const layers = (value: string) => value.split(/,(?![^(]*\))/u).map((layer) => layer.trim());
const isPlain = (layer: string) => SHADOW.test(layer) || layer === "none" || !isBlurred(layer);
const shadowsOfTheirOwn = of("box-shadow").filter(
	(d) => !SHADOW.test(d.value) && !layers(d.value).every((layer) => isPlain(layer)),
);

// ── Words ────────────────────────────────────────────────────────────────────
const WEIGHTS = new Set(["400", "500", "600", "inherit"]);
/** The weight a `font` shorthand names: its first word when that is a number, else regular. */
const weightOf = (d: Declared) =>
	d.property === "font" ? (/^(\d{3})\b/u.exec(d.value)?.[1] ?? "400") : d.value;
const oddWeights = [...of("font-weight"), ...of("font")].filter((d) => !WEIGHTS.has(weightOf(d)));
const capitals = of("text-transform").filter((d) => d.value !== "inherit");
// Initials in a disc, a key's cap and a glyph are not read as words are.
const GLYPH = /avatar|kbd|disclosure|icon/u;
const tooSmall = of("font-size").filter(
	(d) => /^(?:\d|1[01])(?:\.\d+)?px$/u.test(d.value) && !GLYPH.test(d.selector),
);

// ── Chosen ───────────────────────────────────────────────────────────────────
const CHOSEN =
	/\[aria-(?:pressed|selected|checked)="true"\]|\[aria-current|\[data-on\]|\[data-active\]/u;
const PAINT =
	/^(?:background|background-color|color|border-color|border-block-end-color|border-bottom-color)$/u;
const painted = all.filter((d) => CHOSEN.test(d.selector) && PAINT.test(d.property));
// A pressed toggle, with a segment's edge, and a ticked box; the chosen row of a list and the
// row under the keys; and the open tab, with the tab's own edge while it is edited. Then the
// tick inside a ticked box and the quiet preset's ink, which are parts of those and not ways of
// their own.
const PRESSED =
	':is( .dd-chip, .dd-seg > button, .dd-drill-chip, .dd-drill-only, .dd-metric-card )[aria-pressed="true"], .dd-widths > button[aria-checked="true"]';
const OWNERS = [
	PRESSED,
	".dd-fb-check[data-on]",
	':is(.dd-timeline li > button, .dd-fb-preset):is([aria-pressed="true"], [aria-checked="true"]), .dd-list-open[aria-current="page"]',
	'.dd-picker-option[aria-selected="true"], .dd-fb-option[data-active]',
	':is(.dd-tabs, .dd-drill-tabs) button[aria-selected="true"]',
	'.dd-tab:has(> [aria-selected="true"])',
	".dd-fb-check[data-single][data-on]::after",
	'.dd-fb-preset.dd-fb-quiet:is([aria-pressed="true"], [aria-checked="true"])',
];
const chosenElsewhere = painted.filter((d) => !OWNERS.includes(d.selector));
const chosenInTheAccent = painted.filter((d) => d.value.includes("--dd-accent"));
const pressed = painted
	.filter((d) => d.selector === PRESSED)
	.map((d) => `${d.property}: ${d.value}`);

// ── Controls ─────────────────────────────────────────────────────────────────
const HEIGHT = /^(?:height|min-height|min-block-size)$/u;
const height = (selector: string) =>
	all.find((d) => d.selector === selector && HEIGHT.test(d.property))?.value;
const CHIP = ".dd-chip, .dd-reset, .dd-drill-chip, .dd-drill-only";
/** What a chip's own rule says of it, apart from the one rule that draws every chip. */
const chipsOwn = all
	.filter((d) => /^\.dd-(?:chip|drill-chip|drill-only)$/u.test(d.selector))
	.map((d) => d.property);

describe("a corner", () => {
	it("is one of the few the look has, wherever it is", () => {
		expect(sayAll(cornersOffTheScale)).toEqual([]);
	});

	it("is never a pill: a chip is cornered as a button is", () => {
		expect(theme).not.toContain("--dd-radius-pill");
		expect(sayAll(pills)).toEqual([]);
	});

	it("follows the tile's, so a host that sets one sets them all", () => {
		expect(theme).toContain("--dd-radius-control: min(8px, var(--dd-radius));");
		expect(theme).toContain("--dd-radius-small: min(6px, var(--dd-radius));");
		expect(theme).toContain("--dd-radius-mark: min(3px, var(--dd-radius));");
	});
});

describe("what floats over the page", () => {
	it("has the theme's one shadow, which a host sets once: no part casts a shadow of its own", () => {
		expect(sayAll(shadowsOfTheirOwn)).toEqual([]);
	});
});

describe("words", () => {
	it("have three weights: regular, a control's or a label's, and a heading's", () => {
		expect(sayAll(oddWeights)).toEqual([]);
	});

	it("are in the case they were written in: no label is set in capitals", () => {
		expect(sayAll(capitals)).toEqual([]);
	});

	it("are never smaller than 12px", () => {
		expect(sayAll(tooSmall)).toEqual([]);
	});
});

describe("what is chosen", () => {
	it("is said in one place for each kind of thing, so no part says it its own way", () => {
		expect(sayAll(chosenElsewhere)).toEqual([]);
		expect(new Set(painted.map((d) => d.selector)).size).toBe(OWNERS.length);
	});

	it("is never said in the accent, which is kept for focus, links and the data", () => {
		expect(sayAll(chosenInTheAccent)).toEqual([]);
	});

	// Filled, it would read as a second main action beside the one filled button of the view.
	it("gives a pressed toggle the main action's edge and its wash, never its fill", () => {
		expect(pressed).toEqual([
			"background: var(--dd-chosen)",
			"border-color: var(--dd-primary, var(--dd-ink))",
			"color: var(--dd-ink)",
		]);
		expect(theme).toContain(
			"--dd-chosen: color-mix(in srgb, var(--dd-primary, var(--dd-ink)) 10%, transparent);",
		);
	});
});

describe("a control", () => {
	it("is one of two heights, which the theme names: one in a row of controls, one in a row of choices", () => {
		expect(theme).toContain("--dd-control: 32px;");
		expect(theme).toContain("--dd-control-small: 28px;");
		expect(height(CHIP)).toBe("var(--dd-control-small)");
		expect(height(".dd-fb-option")).toBe("var(--dd-control)");
		expect(height(".dd-fb-input")).toBe("var(--dd-control)");
		expect(height(".dd-fb-primary")).toBe("var(--dd-control)");
		expect(height(".dd-fb-icon-button")).toBe("var(--dd-control-small)");
		// A segment is inside its group's edge, a pixel above and below.
		expect(height(".dd-seg-fill > button")).toBe("calc(var(--dd-control) - 2px)");
	});

	it("is a chip the same wherever it is: one rule draws the builder's, the drill's and Reset", () => {
		// The drill's "only" chip says where it stands, and nothing of how it looks.
		expect(chipsOwn).toEqual(["align-self", "margin-block-end"]);
	});
});
