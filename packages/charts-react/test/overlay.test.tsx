import type { HoverStop, Scene } from "@derive-to/dashboards-charts";
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { Tip } from "../src/Overlay";
import { SCENE } from "./scenes";

// The tooltip is placed for its own size. The test page lays nothing out, so a tooltip here
// says it is 20 pixels tall per line it holds, each line 20 pixels under the one before: what
// the placing reads is then what it holds.

const LINE = 20;

/** How far down its tooltip an element's line is: its row's place among the tooltip's lines. */
function lineTop(this: HTMLElement) {
	const row = this.closest(".dd-c-tip-row");
	const lines = row?.parentElement?.children;
	return row === null || lines === undefined ? 0 : [...lines].indexOf(row) * LINE;
}

beforeAll(() => {
	vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function height(
		this: HTMLElement,
	) {
		return this.childElementCount * LINE;
	});
	vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockImplementation(lineTop);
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

/** A stop of eight values, in a box with room for five lines. */
const eight: HoverStop = {
	...low,
	items: Array.from({ length: 8 }, (_, i) => ({
		key: `s${String(i)}`,
		label: `Series ${String(i)}`,
		value: String(i),
		color: "--dd-series-1",
		x: 20,
		y: 10 + i * 10,
	})),
};
const counted = (count: number) => `and ${String(count)} more`;

/** The names of the values the tooltip holds, and what it says of those it does not. */
const held = (container: HTMLElement) => ({
	values: [...container.querySelectorAll(".dd-c-tip-label")].map((label) => label.textContent),
	more: container.querySelector(".dd-c-tip-more")?.textContent,
});

describe("the tooltip", () => {
	it("holds the values its box has room for and counts the rest, so it never hangs out of a short box", () => {
		const { container } = render(<Tip scene={scene} stop={eight} chosen={0} more={counted} />);
		expect(held(container)).toEqual({
			values: ["Series 0", "Series 1", "Series 2"],
			more: "and 5 more",
		});
		expect(tipOf(container)).toEqual({ lines: 5, bottom: 100 });
	});

	it("keeps the value chosen among those it holds, as the keyboard or the pointer moves through them", () => {
		const { container, rerender } = render(
			<Tip scene={scene} stop={eight} chosen={4} more={counted} />,
		);
		expect([held(container).values, marked(container)]).toEqual([
			["Series 3", "Series 4", "Series 5"],
			["Series 4"],
		]);
		rerender(<Tip scene={scene} stop={eight} chosen={7} more={counted} />);
		expect([held(container).values, marked(container)]).toEqual([
			["Series 5", "Series 6", "Series 7"],
			["Series 7"],
		]);
	});

	it("gives up one more value for the hint, when it comes on the same stop", () => {
		const { container, rerender } = render(
			<Tip scene={scene} stop={eight} chosen={0} more={counted} />,
		);
		rerender(<Tip scene={scene} stop={eight} chosen={0} more={counted} hint="Click to open" />);
		expect(held(container)).toEqual({ values: ["Series 0", "Series 1"], more: "and 6 more" });
		expect(tipOf(container)).toEqual({ lines: 5, bottom: 100 });
	});

	it("holds every value where its box has room for them all, and counts none", () => {
		const { container } = render(<Tip scene={scene} stop={two} chosen={0} more={counted} />);
		expect(held(container)).toEqual({ values: ["Open", "Done"], more: undefined });
	});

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
