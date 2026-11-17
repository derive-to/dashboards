import type { HoverStop, Scene } from "@derive-to/dashboards-charts";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useLayoutEffect } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Chart } from "../src/index";
import { useClientLayoutEffect } from "../src/size";

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

const stop = (x: number, title: string, value: string): HoverStop => ({
	x,
	y: 40,
	title,
	items: [{ key: "s", label: "Signups", value, color: "--dd-series-1", x, y: 40 }],
});

/** Three months of one series, stops along x at 20, 100 and 180. */
const SCENE: Scene = {
	width: 200,
	height: 100,
	plot: { x: 10, y: 10, width: 180, height: 80 },
	summary: "Line chart of Signups over 3 months.",
	nodes: [{ kind: "rect", x: 10, y: 10, width: 20, height: 20, fill: "--dd-series-1" }],
	hover: {
		snap: "x",
		stops: [stop(20, "Jan", "120"), stop(100, "Feb", "140"), stop(180, "Mar", "90")],
	},
};

const draw = () => SCENE;
/** The same scene with a wash, which the picture defines as a gradient. */
const WASHED: Scene = {
	...SCENE,
	nodes: [{ kind: "path", d: "M0 0L10 10", fill: { fade: "--dd-series-1", from: 0.2, to: 0 } }],
};
const washed = () => WASHED;

/** The same months drawn again with new values. */
const REDRAWN: Scene = {
	...SCENE,
	hover: {
		snap: "x",
		stops: [stop(20, "Jan", "130"), stop(100, "Feb", "150"), stop(180, "Mar", "95")],
	},
};
const redrawn = () => REDRAWN;

/** The months with February missing: a stop with no value. */
const GAP: Scene = {
	...SCENE,
	hover: {
		snap: "x",
		stops: [
			stop(20, "Jan", "120"),
			{ x: 100, y: 40, title: "Feb", items: [] },
			stop(180, "Mar", "90"),
		],
	},
};
const gap = () => GAP;

/** An item of a stop, by key, label and value. */
const item = (key: string, label: string, value: string) => ({
	key,
	label,
	value,
	color: "--dd-series-1",
	x: 0,
	y: 0,
});

/** Two series named alike, over two stops. */
const ALIKE: Scene = {
	...SCENE,
	hover: {
		snap: "x",
		stops: [
			{ x: 20, y: 0, title: "Jan", items: [item("a", "Tasks", "1"), item("b", "Tasks", "2")] },
			{ x: 100, y: 0, title: "Feb", items: [item("a", "Tasks", "3"), item("b", "Tasks", "4")] },
		],
	},
};
const alike = () => ALIKE;

/** Ranked bars: each row's item keyed by its row, all of one measure. */
const RANKED: Scene = {
	...SCENE,
	hover: {
		snap: "y",
		stops: [
			{ x: 0, y: 10, title: "done", items: [item("done", "Tasks", "9")] },
			{ x: 0, y: 30, title: "open", items: [item("open", "Tasks", "4")] },
		],
	},
};
const ranked = () => RANKED;

/**
 * A chart box with 20px of padding on every side: the box is 240 by 140, and the picture sits
 * 20px in at the scene's own 200 by 100.
 */
function padBox() {
	vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function box(
		this: HTMLElement,
	) {
		return this.classList.contains("dd-c-chart")
			? DOMRect.fromRect({ x: 0, y: 0, width: 240, height: 140 })
			: DOMRect.fromRect({ x: 20, y: 20, width: 200, height: 100 });
	});
}

const chart = () => screen.getByRole("group");
const texts = (selector: string) =>
	[...screen.getByRole("table").querySelectorAll(selector)].map((cell) => cell.textContent);
const tip = (container: HTMLElement) => container.querySelector(".dd-c-tip")?.textContent;
const keys = (...names: string[]) => {
	for (const key of names) fireEvent.keyDown(chart(), { key });
};

describe("a chart", () => {
	it("draws the scene's picture, named by its summary", () => {
		const { container } = render(<Chart draw={draw} width={200} height={100} />);
		expect(container.querySelector(".dd-c-picture svg")?.getAttribute("width")).toBe("200");
		expect(container.querySelector(".dd-c-picture rect")).not.toBeNull();
		expect(chart().getAttribute("aria-label")).toBe(SCENE.summary);
		expect(chart().tabIndex).toBe(0);
	});

	it("measures its box before the browser paints", () => {
		expect(useClientLayoutEffect).toBe(useLayoutEffect);
	});

	it("is an empty box of its height before it knows its width", () => {
		const { container } = render(<Chart draw={draw} height={100} />);
		expect(container.querySelector("svg")).toBeNull();
		expect(chart().style.height).toBe("100px");
	});

	it("lights the stop nearest the pointer, with its title and value, and clears on leave", () => {
		const { container } = render(<Chart draw={draw} width={200} height={100} />);
		fireEvent.pointerMove(chart(), { clientX: 120, clientY: 50 });
		expect(tip(container)).toBe("FebSignups140");
		expect(container.querySelector(".dd-c-rule")?.getAttribute("x1")).toBe("100.5");
		fireEvent.pointerLeave(chart());
		expect(tip(container)).toBeUndefined();
	});

	it("moves through the stops with the arrow keys and selects with Enter", () => {
		const onSelect = vi.fn<(stop: HoverStop, index: number) => void>();
		const { container } = render(
			<Chart draw={draw} width={200} height={100} onSelect={onSelect} />,
		);
		keys("ArrowRight", "ArrowRight");
		expect(tip(container)).toBe("FebSignups140");
		expect(container.querySelector("[aria-live]")?.textContent).toBe("Feb. Signups 140");
		keys("End");
		expect(tip(container)).toBe("MarSignups90");
		keys("Home", "Enter");
		expect(onSelect).toHaveBeenCalledWith(SCENE.hover?.stops[0], 0);
		keys("Escape");
		expect(tip(container)).toBeUndefined();
	});

	it("selects the stop under a click, and tells a linked chart what it lights", () => {
		const onSelect = vi.fn<(stop: HoverStop, index: number) => void>();
		const onHover = vi.fn<(stop: HoverStop | undefined) => void>();
		render(<Chart draw={draw} width={200} height={100} onSelect={onSelect} onHover={onHover} />);
		fireEvent.pointerMove(chart(), { clientX: 170, clientY: 50 });
		fireEvent.pointerMove(chart(), { clientX: 175, clientY: 50 });
		fireEvent.click(chart(), { clientX: 170, clientY: 50 });
		expect(onSelect).toHaveBeenCalledWith(SCENE.hover?.stops[2], 2);
		expect(onHover.mock.calls).toEqual([[SCENE.hover?.stops[2]]]);
	});

	it("carries a table with a row per stop, named once by the chart's summary", () => {
		render(<Chart draw={draw} width={200} height={100} />);
		expect(screen.getByRole("table").querySelector("caption")).toBeNull();
		expect(texts("tbody tr")).toEqual(["Jan120", "Feb140", "Mar90"]);
	});

	it("keeps two series named alike apart in its table", () => {
		render(<Chart draw={alike} width={200} height={100} />);
		expect(texts("thead th")).toEqual(["Tasks", "Tasks"]);
		expect(texts("tbody tr")).toEqual(["Jan12", "Feb34"]);
	});

	it("puts every ranked bar's value in one column", () => {
		render(<Chart draw={ranked} width={200} height={100} />);
		expect(texts("thead th")).toEqual(["Tasks"]);
		expect(texts("tbody td")).toEqual(["9", "4"]);
	});

	it("reads the pointer against the picture, not the padded box around it", () => {
		padBox();
		const { container } = render(<Chart draw={draw} width={200} height={100} />);
		fireEvent.pointerMove(chart(), { clientX: 75, clientY: 60 });
		expect(container.querySelector(".dd-c-stage .dd-c-tip")?.textContent).toBe("JanSignups120");
	});

	it("lights nothing once drawn again, tells a linked chart so, and steps from the start", () => {
		const onHover = vi.fn<(stop: HoverStop | undefined) => void>();
		const { container, rerender } = render(
			<Chart draw={draw} width={200} height={100} onHover={onHover} />,
		);
		keys("End");
		rerender(<Chart draw={redrawn} width={200} height={100} onHover={onHover} />);
		expect(tip(container)).toBeUndefined();
		expect(onHover.mock.calls.at(-1)).toEqual([undefined]);
		keys("ArrowRight");
		expect(tip(container)).toBe("JanSignups130");
	});

	it("selects nothing on a click at a stop with no value", () => {
		const onSelect = vi.fn<(stop: HoverStop, index: number) => void>();
		render(<Chart draw={gap} width={200} height={100} onSelect={onSelect} />);
		fireEvent.click(chart(), { clientX: 100, clientY: 50 });
		expect(onSelect).not.toHaveBeenCalled();
	});

	it("names each picture's ids apart, so two charts never share a gradient", () => {
		const { container } = render(
			<>
				<Chart draw={washed} width={200} height={100} />
				<Chart draw={washed} width={200} height={100} />
			</>,
		);
		const ids = [...container.querySelectorAll("linearGradient")].map((g) => g.id);
		expect(ids).toHaveLength(2);
		expect(new Set(ids).size).toBe(2);
	});
});
