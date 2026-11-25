import { describe, expect, it } from "vitest";
import { lineChart, renderSvg, THEMES } from "../src/index";
import { env, idOf, table } from "./helpers";

// One case for each rule of the picture as SVG text: text is escaped, tokens are CSS variables
// unless a theme is given, and ids are the picture's own. Which colour a series takes is the
// palette's law (`laws/palette.laws.test.ts`).

const picture = (values: readonly number[], title?: string) =>
	lineChart(table([values]), title === undefined ? {} : { title }, env);

describe("the SVG", () => {
	it("can omit per-mark keys while preserving all geometry and accessible text", () => {
		const scene = picture([10, 20, 30]);
		const ordinary = renderSvg(scene, { id: "test" });
		expect(ordinary).toContain("data-key=");
		expect(renderSvg(scene, { id: "test", markKeys: false })).toBe(
			ordinary.replaceAll(/ data-key="[^"]*"/gu, ""),
		);
	});
	it("escapes text, and names tokens as CSS variables", () => {
		const svg = renderSvg(picture([10, 20, 30], 'Tom & "Jerry" <b>'));
		expect(svg).toContain("Tom &amp; &quot;Jerry&quot; &lt;b&gt;");
		expect(svg).toContain('stroke="var(--dd-series-1)"');
	});

	it("stands alone with a theme: every token is written as its colour, ids take the prefix", () => {
		// From zero, so the line has its wash, whose fade has an id.
		const svg = renderSvg(picture([0, 20, 30]), { theme: THEMES.dark, id: "one" });
		expect(svg).not.toContain("var(--dd-");
		expect(svg).toContain(THEMES.dark["--dd-series-1"]);
		expect(svg).toContain('id="one-f0"');
	});

	it.each([
		["light", THEMES.light],
		["dark", THEMES.dark],
	])(
		"paints the %s theme's surface behind a picture that stands alone, so its words read on any page",
		(_name, theme) => {
			const scene = picture([0, 20, 30]);
			const svg = renderSvg(scene, { theme });
			const first = /^<svg[^>]*>(?<first><[^>]*>)/u.exec(svg)?.groups?.first;
			expect(first).toBe(
				`<rect width="${String(scene.width)}" height="${String(scene.height)}" fill="${theme["--dd-surface"]}"/>`,
			);
		},
	);

	it("paints nothing behind a picture the page styles: its surface is the page's", () => {
		const svg = renderSvg(picture([0, 20, 30]));
		expect(svg).not.toMatch(/^<svg[^>]*><rect/u);
		expect(svg).not.toContain('var(--dd-surface)"/>');
	});

	it("gives two pictures with no prefix their own ids, and the same picture the same ones", () => {
		const one = renderSvg(picture([0, 2, 3]));
		expect(idOf(one)).not.toBe(idOf(renderSvg(picture([3, 2, 0]))));
		expect(renderSvg(picture([0, 2, 3]))).toBe(one);
	});
});
