import type { HoverStop, Scene } from "@derive-to/dashboards-charts";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Chart } from "../src/index";

afterEach(cleanup);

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

const chart = () => screen.getByRole("group");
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

	it("carries a table with a row per stop, for screen readers", () => {
		render(<Chart draw={draw} width={200} height={100} />);
		const table = screen.getByRole("table");
		expect(table.querySelector("caption")?.textContent).toBe(SCENE.summary);
		const rows = [...table.querySelectorAll("tbody tr")].map((row) => row.textContent);
		expect(rows).toEqual(["Jan120", "Feb140", "Mar90"]);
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
