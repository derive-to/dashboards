import type { HoverItem, HoverStop } from "@derive-to/dashboards-charts";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Chart } from "../src/index";
import { ALIKE, alike, draw, gap, SCENE } from "./scenes";

// A finger has no hover: a tap is all it has to say both "show me this value" and "open it". So
// the first tap on a value lights it, with its tooltip, and the second opens it. A finger
// dragged along the plot moves the tooltip with it; a mouse opens on its first click, as before.

afterEach(cleanup);

type Select = (stop: HoverStop, item: HoverItem) => void;

const chart = () => screen.getByRole("group");
const tip = (container: HTMLElement) => container.querySelector(".dd-c-tip")?.textContent;
const finger = (x: number, y: number) => ({ clientX: x, clientY: y, pointerType: "touch" });

/** A tap as a browser sends it: the finger down, up and gone, then the click made of it. */
function tap(x: number, y = 50) {
	fireEvent.pointerDown(chart(), finger(x, y));
	fireEvent.pointerUp(chart(), finger(x, y));
	fireEvent.pointerLeave(chart(), finger(x, y));
	fireEvent.click(chart(), { clientX: x, clientY: y });
}

/** A finger put down at one place and dragged through others, then lifted: no click comes of it. */
function drag(from: number, ...through: number[]) {
	fireEvent.pointerDown(chart(), finger(from, 50));
	for (const x of through) fireEvent.pointerMove(chart(), finger(x, 50));
	fireEvent.pointerUp(chart(), finger(through.at(-1) ?? from, 50));
	fireEvent.pointerLeave(chart(), finger(through.at(-1) ?? from, 50));
}

/** A chart of three months whose values open, with a hint, and what it was asked to open. */
function openable(selectable?: (stop: HoverStop) => boolean) {
	const onSelect = vi.fn<Select>();
	const { container } = render(
		<Chart
			draw={draw}
			width={200}
			height={100}
			onSelect={onSelect}
			hint="Tap to open"
			{...(selectable === undefined ? {} : { selectable })}
		/>,
	);
	return { onSelect, container };
}

describe("a chart under a finger", () => {
	it("lights a value on the first tap, with its tooltip and hint, and opens it on the second", () => {
		const { onSelect, container } = openable();
		tap(100);
		expect(tip(container)).toBe("FebSignups140Tap to open");
		expect(onSelect).not.toHaveBeenCalled();
		tap(100);
		expect(onSelect.mock.calls).toEqual([[SCENE.hover?.stops[1], SCENE.hover?.stops[1]?.items[0]]]);
	});

	it("moves the light on a tap elsewhere, and opens only the value tapped twice", () => {
		const { onSelect, container } = openable();
		tap(100);
		tap(180);
		expect(tip(container)).toBe("MarSignups90Tap to open");
		expect(onSelect).not.toHaveBeenCalled();
		tap(180);
		expect(onSelect.mock.calls).toEqual([[SCENE.hover?.stops[2], SCENE.hover?.stops[2]?.items[0]]]);
	});

	it("lights a value that does not open, and never opens it", () => {
		const { onSelect, container } = openable((stop) => stop.key !== "Feb");
		tap(100);
		tap(100);
		tap(100);
		expect(tip(container)).toBe("FebSignups140");
		expect(onSelect).not.toHaveBeenCalled();
	});

	it("chooses between a stop's values by where it taps: the other value is lit, not opened", () => {
		const onSelect = vi.fn<Select>();
		const feb = ALIKE.hover?.stops[1];
		render(<Chart draw={alike} width={200} height={100} onSelect={onSelect} />);
		tap(100, 75);
		tap(100, 25);
		expect(onSelect).not.toHaveBeenCalled();
		tap(100, 25);
		expect(onSelect.mock.calls).toEqual([[feb, feb?.items[0]]]);
	});

	it("follows a finger dragged along the plot, and opens nothing when it lifts", () => {
		const { onSelect, container } = openable();
		drag(20, 60, 100);
		expect(tip(container)).toBe("FebSignups140Tap to open");
		drag(100, 140, 180);
		expect(tip(container)).toBe("MarSignups90Tap to open");
		expect(onSelect).not.toHaveBeenCalled();
	});

	it("opens the value a drag left lit on one tap: it is already showing", () => {
		const { onSelect } = openable();
		drag(20, 100);
		tap(100);
		expect(onSelect.mock.calls).toEqual([[SCENE.hover?.stops[1], SCENE.hover?.stops[1]?.items[0]]]);
	});

	it("does not open a value a drag came back to: the click of a drag is not a second tap", () => {
		const { onSelect, container } = openable();
		tap(100);
		fireEvent.pointerDown(chart(), finger(100, 50));
		fireEvent.pointerMove(chart(), finger(180, 50));
		fireEvent.pointerMove(chart(), finger(100, 50));
		fireEvent.pointerUp(chart(), finger(100, 50));
		fireEvent.click(chart(), { clientX: 100, clientY: 50 });
		expect(tip(container)).toBe("FebSignups140Tap to open");
		expect(onSelect).not.toHaveBeenCalled();
	});

	it("clears when the browser takes the drag to scroll the page", () => {
		const { container } = openable();
		tap(100);
		expect(tip(container)).toBe("FebSignups140Tap to open");
		fireEvent.pointerDown(chart(), finger(100, 50));
		fireEvent.pointerCancel(chart(), finger(100, 80));
		expect(tip(container)).toBeUndefined();
	});

	it("clears on a tap at a stop with no value", () => {
		const { container } = render(<Chart draw={gap} width={200} height={100} />);
		tap(20);
		expect(tip(container)).toBe("JanSignups120");
		tap(100);
		expect(tip(container)).toBeUndefined();
	});

	it("clears on a touch outside the chart, which a finger never leaves as a mouse does", () => {
		const { container } = openable();
		tap(100);
		expect(tip(container)).toBe("FebSignups140Tap to open");
		fireEvent.pointerDown(document.body, finger(400, 400));
		expect(tip(container)).toBeUndefined();
	});

	it("keeps a sideways drag for itself and leaves the page its scroll up and down", () => {
		const { container } = openable();
		const stage = container.querySelector<HTMLElement>(".dd-c-stage");
		expect(stage?.getAttribute("style")).toContain("touch-action: pan-y");
	});
});

describe("a chart under a mouse", () => {
	it("opens a value on the first click, and clears when the mouse leaves", () => {
		const { onSelect, container } = openable();
		const mouse = { clientX: 100, clientY: 50, pointerType: "mouse" };
		fireEvent.pointerMove(chart(), mouse);
		fireEvent.pointerDown(chart(), mouse);
		fireEvent.pointerUp(chart(), mouse);
		fireEvent.click(chart(), { clientX: 100, clientY: 50 });
		expect(onSelect.mock.calls).toEqual([[SCENE.hover?.stops[1], SCENE.hover?.stops[1]?.items[0]]]);
		fireEvent.pointerLeave(chart(), mouse);
		expect(tip(container)).toBeUndefined();
	});

	it("opens on the first click after a finger was used: each click goes by its own pointer", () => {
		const { onSelect } = openable();
		drag(20, 100);
		const mouse = { clientX: 180, clientY: 50, pointerType: "mouse" };
		fireEvent.pointerDown(chart(), mouse);
		fireEvent.click(chart(), { clientX: 180, clientY: 50 });
		expect(onSelect.mock.calls).toEqual([[SCENE.hover?.stops[2], SCENE.hover?.stops[2]?.items[0]]]);
	});
});
