import { describe, expect, it } from "vitest";
import { renderNodes } from "../src/index";

// A blend is a gradient along its own line in the picture's coordinates; a fade is still a
// fade. The writer tells them apart by their fields.
describe("a blended fill", () => {
	const blend = {
		blend: ["--dd-series-1", "--dd-series-2"],
		from: [10, 20],
		to: [110, 60],
	} as const;
	const svg = renderNodes([
		{ kind: "path", d: "M0,0L10,10", fill: blend, key: "a" },
		{
			kind: "rect",
			x: 0,
			y: 0,
			width: 4,
			height: 4,
			fill: { fade: "--dd-series-1", from: 0.2, to: 0 },
		},
	]);

	it("is written once as a gradient in the picture's own coordinates, from one colour to the other", () => {
		expect(svg).toContain('gradientUnits="userSpaceOnUse" x1="10" y1="20" x2="110" y2="60"');
		expect(svg).toContain('<stop offset="0" stop-color="var(--dd-series-1)" stop-opacity="1"/>');
		expect(svg).toContain('<stop offset="1" stop-color="var(--dd-series-2)" stop-opacity="1"/>');
	});

	it("is what its mark is filled with, and leaves a fade a fade", () => {
		const ids = [...svg.matchAll(/<linearGradient id="(?<id>[^"]+)"/gu)].map((m) => m.groups?.id);
		expect(ids).toHaveLength(2);
		expect(ids.map((id) => svg.includes(`fill="url(#${String(id)})"`))).toEqual([true, true]);
		expect(svg).toContain('x1="0" y1="0" x2="0" y2="1"');
	});
});
