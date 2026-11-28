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

// The small chart beside a headline number is 44 pixels tall, and a tooltip of one value with
// its hint is about twice that. Held to such a box the tooltip was cut off and had to be
// scrolled. It stands outside the box, in the page's top layer, which no box of the host clips.
describe("a tooltip its box is too short to hold", () => {
	/** A box 30 pixels tall: a tooltip of a title and one value here is 40. */
	const short: Scene = { ...scene, height: 30 };
	/** Where the box is in a window 1000 by 800: 300 across, 400 down. */
	const box = { left: 300, top: 400, right: 300 + short.width, bottom: 430 };
	const moved = (container: HTMLElement) =>
		container.querySelector<HTMLElement>(".dd-c-tip")?.style.transform;
	const tip = (container: HTMLElement) => container.querySelector<HTMLElement>(".dd-c-tip");

	/** What this page was given, to take back: the measures every test here reads are left as they are. */
	const given: { mockRestore: () => void }[] = [];

	/** A page that draws in its top layer, as every current browser does; the test page has no such layer. */
	function topLayer() {
		const shown = vi.fn<() => void>();
		Object.assign(HTMLElement.prototype, { showPopover: shown, hidePopover: vi.fn<() => void>() });
		given.push(
			vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(box as DOMRect),
			vi.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(1000),
			vi.spyOn(document.documentElement, "clientHeight", "get").mockReturnValue(800),
		);
		return shown;
	}

	afterEach(() => {
		Reflect.deleteProperty(HTMLElement.prototype, "showPopover");
		Reflect.deleteProperty(HTMLElement.prototype, "hidePopover");
		for (const spy of given.splice(0)) spy.mockRestore();
	});

	it("stands over the box in the page's top layer, centred on its stop", () => {
		const shown = topLayer();
		const { container } = render(<Tip scene={short} stop={low} />);
		expect(shown).toHaveBeenCalledTimes(1);
		expect(tip(container)?.getAttribute("popover")).toBe("manual");
		expect(tip(container)?.style.position).toBe("fixed");
		// 60 wide and 40 tall: its middle over the stop at 20, its foot 10 over the box's top.
		expect(moved(container)).toBe("translate(290px, 350px)");
	});

	it("holds every value of its stop, since no box holds it to fewer", () => {
		topLayer();
		const { container } = render(<Tip scene={short} stop={eight} chosen={0} more={counted} />);
		expect(held(container).values).toHaveLength(8);
		expect(held(container).more).toBeUndefined();
	});

	it("follows its box as the page scrolls", () => {
		topLayer();
		const { container } = render(<Tip scene={short} stop={low} />);
		given.push(
			vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({
				...box,
				top: 200,
				bottom: 230,
			} as DOMRect),
		);
		window.dispatchEvent(new Event("scroll"));
		expect(moved(container)).toBe("translate(290px, 150px)");
	});

	it("stays inside its box, to be scrolled, on a page with no top layer to draw in", () => {
		const { container } = render(<Tip scene={short} stop={low} />);
		expect(tip(container)?.hasAttribute("popover")).toBe(false);
		expect(tip(container)?.style.position).toBe("absolute");
	});

	it("leaves a box with room for it as it was: inside, and out of the top layer", () => {
		const shown = topLayer();
		const { container } = render(<Tip scene={scene} stop={low} />);
		expect(shown).not.toHaveBeenCalled();
		expect(tip(container)?.style.position).toBe("absolute");
		// Its stop is low in a box 100 tall: the tooltip is held inside, its foot on the box's.
		expect(tipOf(container)).toEqual({ lines: 2, bottom: 100 });
	});
});
