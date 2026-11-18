// @vitest-environment node
import type { Env } from "@derive-to/dashboards-charts";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Chart } from "../src/index";
import { draw, SCENE } from "./scenes";

// On a server there is no window, no box to measure and no paint. A chart of a stated size is
// drawn in its first markup. One whose box is still to be measured cannot be drawn, but what it
// says does not wait for its picture: its summary and its table are in the first markup, in a
// box of the height it was given. Neither makes React warn.

afterEach(() => {
	vi.restoreAllMocks();
});

/** The ways a chart is sized with something left to measure, each with the size its words are written for. */
const MEASURED = [
	{ given: "only a height", size: { height: 100 }, wordsFor: { width: 640, height: 100 } },
	{ given: "only a width", size: { width: 200 }, wordsFor: { width: 200, height: 360 } },
	{ given: "no size", size: {}, wordsFor: { width: 640, height: 360 } },
];

describe("a chart on a server", () => {
	it("draws a chart of a stated size in its first markup", () => {
		const html = renderToString(<Chart draw={draw} width={200} height={100} />);
		expect(html).toContain('viewBox="0 0 200 100"');
		expect(html).toContain(`aria-label="${SCENE.summary}"`);
	});

	it.each(MEASURED)(
		"given $given, says the chart in words and draws no picture yet",
		({ size }) => {
			const warned = vi.spyOn(console, "error").mockReturnValue();
			const html = renderToString(<Chart draw={draw} {...size} caption="Signups by month" />);
			expect(html).toContain(`aria-label="${SCENE.summary}"`);
			expect(html).toContain("<caption>Signups by month</caption>");
			expect(html).toContain('<th scope="row">Feb</th><td>140</td>');
			expect(html).not.toContain("<svg");
			expect(warned).not.toHaveBeenCalled();
		},
	);

	it("keeps a box of a stated height that height, so the page does not jump when the picture comes", () => {
		expect(renderToString(<Chart draw={draw} height={100} />)).toContain("height:100px");
	});

	it.each(MEASURED)(
		"given $given, writes its words for what it was given and a usual tile's room for the rest",
		({ size, wordsFor }) => {
			const sizes: { width: number; height: number }[] = [];
			const seen = (env: Env) => {
				sizes.push({ width: env.width, height: env.height });
				return SCENE;
			};
			renderToString(<Chart draw={seen} {...size} />);
			expect(sizes).toEqual([wordsFor]);
		},
	);
});
