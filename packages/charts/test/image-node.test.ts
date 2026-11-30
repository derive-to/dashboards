import { describe, expect, it } from "vitest";
import {
	type ImageNode,
	pictureAllowed,
	renderNodes,
	renderSvg,
	type Scene,
	tableMeasure,
} from "../src/index";
import { rightOf } from "../src/layout/extent";

// One case for each rule of a picture as a mark: which addresses a chart may load a picture from,
// how a picture is written as SVG (scaled to fill its box, cut to a circle when it is round), and
// that one from any other address is never written.

const FACE = "https://example.com/faces/a.png";

const picture = (more: Partial<ImageNode> = {}): ImageNode => ({
	kind: "image",
	href: FACE,
	x: 10,
	y: 20,
	width: 22,
	height: 22,
	...more,
});

const sceneOf = (node: ImageNode): Scene => ({
	width: 100,
	height: 80,
	plot: { x: 0, y: 0, width: 100, height: 80 },
	summary: "A picture.",
	nodes: [node],
});

describe("a picture's address", () => {
	it.each([
		["https://example.com/a.png", true],
		["https://example.com/a.png?size=44&round=1", true],
		["data:image/png;base64,iVBORw0KGgo=", true],
		["data:image/svg+xml,%3Csvg%3E%3C/svg%3E", true],
		["http://example.com/a.png", false],
		["//example.com/a.png", false],
		["/logos/a.png", false],
		["a.png", false],
		["", false],
		["javascript:alert(1)", false],
		["data:text/html,<script>alert(1)</script>", false],
		["blob:https://example.com/1f0c", false],
		["file:///etc/hosts", false],
		// A browser reads past a space or another case; the rule does not, so neither is let through.
		[" https://example.com/a.png", false],
		["HTTPS://example.com/a.png", false],
		["Data:image/png;base64,iVBORw0KGgo=", false],
	])("%j is allowed: %j", (href, allowed) => {
		expect(pictureAllowed(href)).toBe(allowed);
	});
});

describe("a picture as SVG", () => {
	it("is an image in its box, scaled to fill it", () => {
		expect(renderNodes([picture()])).toBe(
			`<image href="${FACE}" x="10" y="20" width="22" height="22" preserveAspectRatio="xMidYMid slice"/>`,
		);
	});

	it("is cut to a circle about its middle when it is round, by a clip of its own", () => {
		const svg = renderNodes([picture({ round: 11 })]);
		const id = /<clipPath id="(?<id>[^"]+)"><circle cx="21" cy="31" r="11"\/><\/clipPath>/u.exec(
			svg,
		)?.groups?.id;
		expect(id).toBeDefined();
		expect(svg).toContain(`clip-path="url(#${String(id)})"`);
	});

	it("names its clip with the picture's own prefix, so two pictures on a page share no id", () => {
		const svg = renderSvg(sceneOf(picture({ round: 11 })), { id: "one" });
		expect(svg).toMatch(/<clipPath id="one-i[^"]+">/u);
	});

	it("carries its part and its key, and no key when keys are left out", () => {
		const node = picture({ part: "dot", key: "Kite" });
		expect(renderNodes([node])).toContain('data-part="dot" data-key="Kite"');
		expect(renderNodes([node], { markKeys: false })).not.toContain("data-key");
	});

	it("escapes its address", () => {
		const svg = renderNodes([picture({ href: 'https://example.com/a.png?a=1&b="2"<' })]);
		expect(svg).toContain('href="https://example.com/a.png?a=1&amp;b=&quot;2&quot;&lt;"');
	});

	it.each([
		["http://example.com/a.png"],
		["javascript:alert(1)"],
		["data:text/html,<script>alert(1)</script>"],
		["/logos/a.png"],
	])("writes nothing for a picture from %j", (href) => {
		expect(renderNodes([picture({ href, round: 11 })])).toBe("");
	});
});

describe("a picture among marks", () => {
	it("reaches as far right as its box", () => {
		expect(rightOf(picture(), tableMeasure)).toBe(32);
	});
});
