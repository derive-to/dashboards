import type { TileAnswer } from "@derive-to/dashboards-core";
import { ENGLISH, type TileDrill } from "@derive-to/dashboards-react";
import { act } from "@testing-library/react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { BarTile, LineTile } from "../src/index";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** Tasks and hours by week: two series, with a large exact amount. */
const answer = {
	widgetId: "w",
	columns: [
		{ id: "d1", role: "dimension", label: "Week", type: "string", member: "task.week" },
		{ id: "m1", role: "measure", label: "Tasks", type: "int" },
		{ id: "m2", role: "measure", label: "Hours", type: "int" },
	],
	rows: [
		["W1", 2, "9007199254740993"],
		["W2", 5, 3],
		["W3", 4, 6],
	],
	status: "complete",
	receipt: { calendar: { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 } },
} as unknown as TileAnswer;

const widget = { kind: "line", title: "Weekly work", queries: {} } as const;

/** Renders a tile, hands its host to `check`, then unmounts it. */
function rendered(tile: React.ReactElement, check: (host: HTMLElement) => void) {
	const host = document.createElement("div");
	document.body.append(host);
	const root = createRoot(host);
	act(() => {
		root.render(tile);
	});
	check(host);
	act(() => {
		root.unmount();
	});
	host.remove();
}

const drill: TileDrill = {
	open: () => {},
	openAll: () => {},
	items: () => {
		// No items here.
	},
	props: (row) => ({
		role: "button",
		tabIndex: -1,
		"aria-label": `row ${JSON.stringify(row)}`,
		"data-drill": "",
		"data-roving": "",
		onClick: () => {},
		onKeyDown: () => {},
	}),
};

describe("a chart without drill", () => {
	it("reads as a table of exact values to a screen reader, the picture hidden from it", () => {
		rendered(<LineTile answer={answer} widget={widget} messages={ENGLISH} />, (host) => {
			const table = host.querySelector("table");
			// Hidden by a box around it: the class on a table itself would widen a narrow page.
			expect(table?.className).toBe("");
			expect(table?.parentElement?.className).toBe("dd-sr-only");
			expect(table?.querySelector("caption")?.textContent).toBe(
				"Weekly work, a line chart of 3 points",
			);
			const cells = [...host.querySelectorAll("table tr")].map((tr) =>
				[...tr.children].map((c) => c.textContent),
			);
			expect(cells[0]).toEqual(["", "Tasks", "Hours"]);
			expect(cells[1]?.[0]).toBe("W1");
			// Every digit of a number past what a float holds, written as any number is.
			expect(cells[1]?.[2]).toBe("9,007,199,254,740,993");
			expect(host.querySelector(".dd-chart-picture")?.getAttribute("aria-hidden")).toBe("true");
			expect(host.querySelectorAll("[tabindex='0'], button")).toHaveLength(0);
		});
	});
});

describe("a chart's marks with drill", () => {
	it("are one tab stop however many there are, and arrow keys walk them", () => {
		const bar = { ...widget, kind: "bar" } as const;
		rendered(<BarTile answer={answer} widget={bar} messages={ENGLISH} drill={drill} />, (host) => {
			const list = host.querySelector(".dd-chart-marks");
			expect(list?.getAttribute("aria-label")).toBe(ENGLISH.chartPoints);
			const buttons = [...host.querySelectorAll<HTMLButtonElement>(".dd-chart-marks button")];
			expect(buttons.map((b) => b.tabIndex)).toEqual([0, -1, -1, -1, -1, -1]);
			/** Presses a key on the mark with focus, and says which mark has focus after. */
			const press = (key: string) => {
				act(() => {
					document.activeElement?.dispatchEvent(
						new KeyboardEvent("keydown", { key, bubbles: true }),
					);
				});
				return buttons.indexOf(document.activeElement as HTMLButtonElement);
			};
			act(() => {
				buttons[0]?.focus();
			});
			expect(press("End")).toBe(5);
			expect(buttons.map((b) => b.tabIndex)).toEqual([-1, -1, -1, -1, -1, 0]);
			// Arrows stop at either end; Home and End go there; any other key moves nothing.
			expect(["ArrowRight", "ArrowDown"].map((key) => press(key))).toEqual([5, 5]);
			expect(["Home", "ArrowLeft", "ArrowUp"].map((key) => press(key))).toEqual([0, 0, 0]);
			expect(["ArrowRight", "ArrowDown", "ArrowUp", "Enter"].map((key) => press(key))).toEqual([
				1, 2, 1, 1,
			]);
		});
	});
});
