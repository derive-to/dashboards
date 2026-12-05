import type { HoverItem, HoverStop } from "@derive-to/dashboards-charts";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Chart } from "../src/index";
import { ALIKE, alike, draw, gap, ranked, redrawn, SCENE, washed } from "./scenes";

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

/**
 * A chart box with 20px of padding on every side: the box is 240 by 140, and the picture sits
 * 20px in at the scene's own 200 by 100.
 */
function padBox() {
	vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function box(
		this: HTMLElement,
	) {
		return this.classList.contains("dd-chart")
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

describe("a chart with rows it had no room for", () => {
	it("tells its box the height that draws them all, for a box that can grow to take", () => {
		const { container } = render(
			<Chart draw={() => ({ ...SCENE, wants: 320 })} width={200} height={100} />,
		);
		const stage = container.querySelector<HTMLElement>(".dd-c-stage");
		expect(stage?.style.minHeight).toBe("calc(var(--dd-chart-grow, 0) * 320px)");
		cleanup();
		const all = render(<Chart draw={draw} width={200} height={100} />);
		const whole = all.container.querySelector<HTMLElement>(".dd-c-stage");
		expect(whole?.style.minHeight).toBe("0");
	});
});

/** A text of the house's small grey words, of some part of a scene. */
const words = (part: "header" | "more", text: string) =>
	({ kind: "text", part, x: 0, y: 8, text, size: 11, fill: "--dd-muted" }) as const;

/** What a host's words for a chart with no room say over its picture; nothing when not shown. */
const shown = (container: HTMLElement) =>
	container.querySelector(".dd-tile-state")?.textContent ?? null;

describe("a chart with no room for its plot", () => {
	const ENLARGE = "Enlarge the tile to see the chart.";

	it.each([
		["nothing at all", [], ENLARGE],
		["only its title", [words("header", "Revenue by plan")], ENLARGE],
		[
			"its title and why it draws nothing",
			[words("header", "Revenue by plan"), words("more", "No rows")],
			null,
		],
	])(
		"shows the host's words, unless the picture says why it draws nothing, over a picture that draws %s",
		(_case, nodes, host) => {
			const bare = { ...SCENE, nodes, hover: { snap: "x" as const, stops: [] } };
			const { container } = render(
				<Chart draw={() => bare} width={200} height={100} noPlot={ENLARGE} />,
			);
			expect(shown(container)).toBe(host);
		},
	);
});

describe("a chart", () => {
	it("draws the scene's picture, named by its summary", () => {
		const { container } = render(<Chart draw={draw} width={200} height={100} />);
		expect(container.querySelector(".dd-chart-picture svg")?.getAttribute("width")).toBe("200");
		expect(container.querySelector(".dd-chart-picture rect")).not.toBeNull();
		expect(chart().getAttribute("aria-label")).toBe(SCENE.summary);
		expect(chart().tabIndex).toBe(0);
	});

	it("never holds its parent open: in a host's grid or flex row it may shrink below its picture", () => {
		// The picture's width attribute is a min-content width; a grid item's least width is
		// that by default, so a `1fr` track would never narrow past the last picture drawn.
		render(<Chart draw={draw} height={100} />);
		expect(chart().style.minWidth).toMatch(/^0(px)?$/u);
	});

	it("is an empty stage of its height before it knows its width", () => {
		const { container } = render(<Chart draw={draw} height={100} />);
		expect(container.querySelector("svg")).toBeNull();
		expect(container.querySelector<HTMLElement>(".dd-c-stage")?.style.height).toBe("100px");
	});

	it("keeps what is under the picture inside its box: a fixed height is the picture's, and the box grows past it", () => {
		const { container } = render(
			<Chart draw={draw} width={200} height={100}>
				<p className="dd-chart-note">A note</p>
			</Chart>,
		);
		expect(container.querySelector(".dd-chart > .dd-c-stage + .dd-chart-note")).not.toBeNull();
		expect(container.querySelector<HTMLElement>(".dd-c-stage")?.style.height).toBe("100px");
		expect(chart().style.height).toBe("auto");
	});

	it("lights the stop nearest the pointer, with its title and value, and clears on leave", () => {
		const { container } = render(<Chart draw={draw} width={200} height={100} />);
		fireEvent.pointerMove(chart(), { clientX: 120, clientY: 50 });
		expect(tip(container)).toBe("FebSignups140");
		fireEvent.pointerLeave(chart());
		expect(tip(container)).toBeUndefined();
	});

	it("moves through the stops with the arrow keys and selects with Enter", () => {
		const onSelect = vi.fn<(stop: HoverStop, item: HoverItem) => void>();
		const { container } = render(
			<Chart draw={draw} width={200} height={100} onSelect={onSelect} />,
		);
		keys("ArrowRight", "ArrowRight");
		expect(tip(container)).toBe("FebSignups140");
		expect(container.querySelector("[aria-live]")?.textContent).toBe("Feb. Signups 140");
		keys("End");
		expect(tip(container)).toBe("MarSignups90");
		keys("Home", "Enter");
		expect(onSelect).toHaveBeenCalledWith(SCENE.hover?.stops[0], SCENE.hover?.stops[0]?.items[0]);
		keys("Escape");
		expect(tip(container)).toBeUndefined();
	});

	it("shows the hint in the tooltip, and speaks the value's own spoken form and how to move", () => {
		const onSelect = vi.fn<(stop: HoverStop, item: HoverItem) => void>();
		const { container } = render(
			<Chart
				draw={draw}
				width={200}
				height={100}
				onSelect={onSelect}
				hint="Click to open"
				spoken={(_stop, item) => `${item.value}, open it.`}
				instruction="Arrow keys move"
			/>,
		);
		keys("ArrowRight");
		expect(tip(container)).toBe("JanSignups120Click to open");
		expect(container.querySelector("[aria-live]")?.textContent).toBe("Jan. 120, open it.");
		const described = String(chart().getAttribute("aria-describedby"));
		expect(container.querySelector(`[id="${described}"]`)?.textContent).toBe("Arrow keys move");
	});

	it("selects the stop under a click, and tells a linked chart what it lights", () => {
		const onSelect = vi.fn<(stop: HoverStop, item: HoverItem) => void>();
		const onHover = vi.fn<(stop: HoverStop | undefined) => void>();
		render(<Chart draw={draw} width={200} height={100} onSelect={onSelect} onHover={onHover} />);
		fireEvent.pointerMove(chart(), { clientX: 170, clientY: 50 });
		fireEvent.pointerMove(chart(), { clientX: 175, clientY: 50 });
		fireEvent.click(chart(), { clientX: 170, clientY: 50 });
		expect(onSelect).toHaveBeenCalledWith(SCENE.hover?.stops[2], SCENE.hover?.stops[2]?.items[0]);
		expect(onHover.mock.calls).toEqual([[SCENE.hover?.stops[2]]]);
	});

	it("carries a table with a row per stop, hidden by a box around it, under its caption, the summary said only by the chart", () => {
		render(<Chart draw={draw} width={200} height={100} caption="Signups by month" />);
		expect(screen.getByRole("table").hasAttribute("aria-label")).toBe(false);
		expect(screen.getByRole("table").className).toBe("");
		expect(screen.getByRole("table").parentElement?.className).toBe("dd-sr-only");
		expect(texts("caption")).toEqual(["Signups by month"]);
		expect(texts("tbody tr")).toEqual(["Jan120", "Feb140", "Mar90"]);
	});

	it("offers nothing on a value that does not open: no hint, no pointer cursor, no select", () => {
		const onSelect = vi.fn<(stop: HoverStop, item: HoverItem) => void>();
		const { container } = render(
			<Chart
				draw={draw}
				width={200}
				height={100}
				onSelect={onSelect}
				selectable={(stop) => stop.key !== "Feb"}
				hint="Open"
			/>,
		);
		fireEvent.pointerMove(chart(), { clientX: 20, clientY: 50 });
		expect([chart().dataset.drillable, chart().dataset.opens]).toEqual(["true", "true"]);
		fireEvent.pointerMove(chart(), { clientX: 100, clientY: 50 });
		expect([tip(container), chart().dataset.opens]).toEqual(["FebSignups140", "false"]);
		expect(chart().dataset.drillable).toBe("true");
		fireEvent.click(chart(), { clientX: 100, clientY: 50 });
		keys("Home", "ArrowRight", "Enter");
		expect(container.querySelector("[aria-live]")?.textContent).toBe(
			"Feb. Signups 140 Nothing to open here.",
		);
		expect(onSelect).not.toHaveBeenCalled();
	});

	it("puts each item in its key's column, so two series named alike stay apart", () => {
		render(<Chart draw={alike} width={200} height={100} />);
		expect(texts("thead th")).toEqual(["Tasks", "Tasks"]);
		expect(texts("tbody tr")).toEqual(["Jan1", "Feb34"]);
	});

	it("selects the value nearest a click, and the value up and down choose with Enter", () => {
		const onSelect = vi.fn<(stop: HoverStop, item: HoverItem) => void>();
		const feb = ALIKE.hover?.stops[1];
		render(<Chart draw={alike} width={200} height={100} onSelect={onSelect} hint="Open" />);
		fireEvent.click(chart(), { clientX: 100, clientY: 75 });
		keys("End", "ArrowDown");
		expect(screen.getByRole("group").querySelector("[aria-live]")?.textContent).toBe(
			"Feb, Tasks 4",
		);
		keys("Enter", "ArrowUp", "Enter");
		expect(onSelect.mock.calls).toEqual([
			[feb, feb?.items[1]],
			[feb, feb?.items[1]],
			[feb, feb?.items[0]],
		]);
	});

	it("does nothing on a click on a value that does not open, though another value of its stop does", () => {
		const onSelect = vi.fn<(stop: HoverStop, item: HoverItem) => void>();
		const { container } = render(
			<Chart
				draw={alike}
				width={200}
				height={100}
				onSelect={onSelect}
				selectable={(_stop, item) => item.key !== "b"}
				hint="Open"
			/>,
		);
		fireEvent.pointerMove(chart(), { clientX: 100, clientY: 80 });
		expect([tip(container), chart().dataset.opens]).toEqual(["FebTasks3Tasks4", "false"]);
		fireEvent.click(chart(), { clientX: 100, clientY: 80 });
		expect(onSelect).not.toHaveBeenCalled();
		fireEvent.pointerMove(chart(), { clientX: 100, clientY: 20 });
		expect([tip(container), chart().dataset.opens]).toEqual(["FebTasks3Tasks4Open", "true"]);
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

	it("lights and selects nothing under a pointer at a stop with no value", () => {
		const onSelect = vi.fn<(stop: HoverStop, item: HoverItem) => void>();
		const { container } = render(<Chart draw={gap} width={200} height={100} onSelect={onSelect} />);
		fireEvent.pointerMove(chart(), { clientX: 100, clientY: 50 });
		expect(tip(container)).toBeUndefined();
		fireEvent.click(chart(), { clientX: 100, clientY: 50 });
		expect(onSelect).not.toHaveBeenCalled();
	});

	it("stops the keyboard at a stop with no value, saying so as the table does", () => {
		const onSelect = vi.fn<(stop: HoverStop, item: HoverItem) => void>();
		const { container } = render(
			<Chart draw={gap} width={200} height={100} onSelect={onSelect} noValue="No value" />,
		);
		keys("ArrowRight", "ArrowRight");
		expect(tip(container)).toBe("FebNo value");
		expect(container.querySelector("[aria-live]")?.textContent).toBe("Feb. Signups No value");
		expect(texts("tbody tr")).toEqual(["Jan120", "FebNo value", "Mar90"]);
		keys("Enter");
		expect(onSelect).not.toHaveBeenCalled();
		expect(container.querySelector("[aria-live]")?.textContent).toBe(
			"Feb. Signups No value Nothing to open here.",
		);
		keys("ArrowRight");
		expect(container.querySelector("[aria-live]")?.textContent).not.toContain("Nothing to open");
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
