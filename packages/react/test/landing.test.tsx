import type { LayoutItem, Tab } from "@derive-to/dashboards-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { landingOf } from "../src/landing";

afterEach(() => {
	vi.restoreAllMocks();
	document.body.replaceChildren();
});

// Where the pointer means a dragged tile to go: a side of a tile, a tab, or the grid's own cell.

const layout: LayoutItem[] = [
	{ widget: "a", x: 0, y: 0, w: 12, h: 4 },
	{ widget: "b", x: 0, y: 4, w: 12, h: 4 },
];
const tab: Tab = { id: "main", title: "Main", layout };
const boxes = [{ widget: "a", box: new DOMRect(0, 100, 1200, 200) }];
const item: LayoutItem = { widget: "b", x: 0, y: 0, w: 12, h: 4 };
const least = () => ({ w: 3, h: 2 });
const land = (clientX: number, clientY: number) =>
	landingOf({ mode: "move", boxes }, tab, { item, pointer: { clientX, clientY }, least });
const widths = (of: readonly LayoutItem[] = []) =>
	of.toSorted((x, y) => x.x - y.x).map((i) => [i.widget, i.w]);

describe("a tile let go", () => {
	it("near a side of another shares its row", () => {
		expect(widths(land(1190, 200).layout)).toEqual([
			["a", 6],
			["b", 6],
		]);
		expect(widths(land(10, 200).layout)).toEqual([
			["b", 6],
			["a", 6],
		]);
	});

	it("in the middle of another, or near its top, takes the grid's cell", () => {
		expect(land(600, 200)).toEqual({ item });
		expect(land(10, 110)).toEqual({ item });
	});

	it("over another tab goes to that tab, and over its own stays", () => {
		const strip = document.createElement("div");
		strip.className = "dd-tabs";
		for (const [i, id] of ["main", "more"].entries()) {
			const button = document.createElement("button");
			button.setAttribute("role", "tab");
			button.dataset["tab"] = id;
			vi.spyOn(button, "getBoundingClientRect").mockReturnValue(new DOMRect(i * 100, 0, 100, 40));
			strip.append(button);
		}
		document.body.append(strip);
		expect(land(150, 20)).toEqual({ item, tab: "more" });
		expect(land(50, 20)).toEqual({ item });
	});
});
