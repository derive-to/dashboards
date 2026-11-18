import type { HoverStop, Scene } from "@derive-to/dashboards-charts";
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { Tip } from "../src/Overlay";
import { SCENE } from "./scenes";

// The tooltip is placed for its own size. The test page lays nothing out, so a tooltip here
// says it is 20 pixels tall per line it holds: what the placing reads is then what it holds.

const LINE = 20;

beforeAll(() => {
	vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function height(
		this: HTMLElement,
	) {
		return this.childElementCount * LINE;
	});
	vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(60);
});
afterEach(cleanup);

/** A stop low in the chart, its one value 10 pixels over the box's bottom edge. */
const low: HoverStop = {
	key: "Mar",
	x: 20,
	y: 90,
	title: "Mar",
	items: [{ key: "s", label: "Signups", value: "90", color: "--dd-series-1", x: 20, y: 90 }],
};
const scene: Scene = { ...SCENE, hover: { snap: "x", stops: [low] } };

/** How many lines the tooltip holds, and where its bottom edge sits from the place it was moved to. */
function tipOf(container: HTMLElement) {
	const tip = container.querySelector<HTMLElement>(".dd-c-tip");
	if (tip === null) return null;
	const top = Number(/translate\(-?\d+px, (-?\d+)px\)/u.exec(tip.style.transform)?.[1]);
	return { lines: tip.childElementCount, bottom: top + tip.childElementCount * LINE };
}

/** A stop of two values, one over the other. */
const two: HoverStop = {
	...low,
	items: [
		{ key: "a", label: "Open", value: "4", color: "--dd-series-1", x: 20, y: 30 },
		{ key: "b", label: "Done", value: "9", color: "--dd-series-2", x: 20, y: 70 },
	],
};

/** The labels of the tooltip's rows marked as the value a click or Enter opens. */
const marked = (container: HTMLElement) =>
	[...container.querySelectorAll(".dd-c-tip-row[data-chosen] .dd-c-tip-label")].map(
		(label) => label.textContent,
	);

describe("the tooltip", () => {
	it("marks the one value of several that a click or Enter opens, and none where the stop holds one", () => {
		const { container, rerender } = render(<Tip scene={scene} stop={two} chosen={1} />);
		expect(marked(container)).toEqual(["Done"]);
		rerender(<Tip scene={scene} stop={low} chosen={0} />);
		expect(marked(container)).toEqual([]);
	});

	it("is placed again, inside the box, when its hint comes on the same stop", () => {
		const { container, rerender } = render(<Tip scene={scene} stop={low} />);
		rerender(<Tip scene={scene} stop={low} hint="Click to open" />);
		expect(tipOf(container)).toEqual({ lines: 3, bottom: 100 });
	});
});
