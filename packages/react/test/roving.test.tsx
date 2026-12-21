import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { tileDrill } from "../src/drill/props";
import { Dashboard, DashboardsProvider } from "../src/index";
import { ENGLISH } from "../src/messages";
import { TableTile } from "../src/renderers/index";
import { Roving } from "../src/roving";
import { fakeClient } from "./fake";

// The keyboard model of a tile, as React Aria's grid has it: a tile's marks are one tab stop.
// Tab reaches the tile's marks once and leaves them on the next press; arrow keys move between
// them (Up and Down by row in a table, Left and Right along a row), Home and End go to the first
// and last of a row (Ctrl for the table's), and the mark last moved to is the one Tab comes back to.

afterEach(cleanup);

const answer = {
	widgetId: "byAssignee",
	columns: [
		{ id: "d1", role: "dimension", label: "Assignee", type: "string", member: "task.assignee" },
		{ id: "m1", role: "measure", label: "Hours", type: "int" },
		{ id: "m2", role: "measure", label: "Tasks", type: "int" },
	],
	rows: [
		["Ada", 12, 3],
		["Bea", 7, 1],
		["Cy", 4, 2],
	],
	status: "complete",
	receipt: {},
	drill: { execution: "exec", answer: "now" },
} as const;

function table() {
	const drill = tileDrill({
		answer,
		format: { messages: ENGLISH, locale: "en-US" },
		origin: { kind: "dashboard", dashboardId: "work", widgetId: "byAssignee", picks: {} },
		onDrill: () => {},
	});
	render(
		<Roving>
			<TableTile
				answer={answer as never}
				widget={{ kind: "table" } as never}
				messages={ENGLISH}
				locale="en-US"
				{...(drill === undefined ? {} : { drill })}
			/>
		</Roving>,
	);
}

const mark = (name: string) => screen.getByRole("button", { name: new RegExp(`^${name}\\.`, "u") });
const stops = () =>
	[...document.querySelectorAll<HTMLElement>("[data-drill]")].filter((m) => m.tabIndex === 0);

describe("a tile's marks are one tab stop", () => {
	it("has one mark Tab reaches, the first", () => {
		table();
		expect(document.querySelectorAll("[data-drill]")).toHaveLength(6);
		expect(stops()).toEqual([mark("Ada, Hours 12")]);
	});

	it("moves along a row with Left and Right, and down a column with Up and Down", () => {
		table();
		const first = mark("Ada, Hours 12");
		first.focus();
		fireEvent.keyDown(first, { key: "ArrowRight" });
		expect(document.activeElement).toBe(mark("Ada, Tasks 3"));
		fireEvent.keyDown(document.activeElement as Element, { key: "ArrowDown" });
		expect(document.activeElement).toBe(mark("Bea, Tasks 1"));
		fireEvent.keyDown(document.activeElement as Element, { key: "ArrowLeft" });
		expect(document.activeElement).toBe(mark("Bea, Hours 7"));
		fireEvent.keyDown(document.activeElement as Element, { key: "ArrowUp" });
		expect(document.activeElement).toBe(first);
	});

	it("goes to the row's ends with Home and End, the table's with Ctrl, and stays put at either end", () => {
		table();
		const first = mark("Ada, Hours 12");
		first.focus();
		fireEvent.keyDown(first, { key: "End" });
		expect(document.activeElement).toBe(mark("Ada, Tasks 3"));
		fireEvent.keyDown(document.activeElement as Element, { key: "Home" });
		expect(document.activeElement).toBe(first);
		fireEvent.keyDown(first, { key: "End", ctrlKey: true });
		expect(document.activeElement).toBe(mark("Cy, Tasks 2"));
		fireEvent.keyDown(document.activeElement as Element, { key: "ArrowDown" });
		expect(document.activeElement).toBe(mark("Cy, Tasks 2"));
		fireEvent.keyDown(document.activeElement as Element, { key: "Home", ctrlKey: true });
		expect(document.activeElement).toBe(first);
	});

	it("keeps the mark last moved to as the one Tab comes back to", () => {
		table();
		const first = mark("Ada, Hours 12");
		first.focus();
		fireEvent.keyDown(first, { key: "ArrowDown" });
		expect(stops()).toEqual([mark("Bea, Hours 7")]);
	});
});

describe("a mark that cannot be reached", () => {
	const roving = (folded: boolean, answered: boolean) => (
		<Roving>
			{answered ? (
				<button type="button" data-roving="">
					Value
				</button>
			) : null}
			<span data-roving-actions="">
				<button type="button" data-roving="" style={folded ? { display: "none" } : {}}>
					Explore
				</button>
				<button type="button" data-roving="">
					More
				</button>
			</span>
		</Roving>
	);
	const reached = () =>
		[...document.querySelectorAll<HTMLElement>("[data-roving]")]
			.filter((item) => item.tabIndex === 0)
			.map((item) => item.textContent);

	it("never holds the tab stop, nor takes an arrow key", () => {
		render(roving(true, true));
		expect(reached()).toEqual(["Value"]);
		const value = screen.getByText("Value");
		value.focus();
		fireEvent.keyDown(value, { key: "ArrowDown" });
		expect(document.activeElement?.textContent).toBe("More");
	});

	it("gives the stop to the answer's first mark once it is drawn, though a button came first", async () => {
		const shown = render(roving(false, false));
		expect(reached()).toEqual(["Explore"]);
		shown.rerender(roving(false, true));
		await expect.poll(reached).toEqual(["Value"]);
	});
});

describe("a dashboard", () => {
	it("gives each tile's marks one tab stop, a headline's and its period before's included", async () => {
		render(
			<DashboardsProvider client={fakeClient([])} locale="en-US">
				<Dashboard id="default:acme" />
			</DashboardsProvider>,
		);
		await screen.findByRole("button", { name: /^open, 3\. Open what is behind it\.$/u });
		const tiles = [...document.querySelectorAll<HTMLElement>(".dd-tile")].map((tile) => {
			const marks = [...tile.querySelectorAll<HTMLElement>("[data-drill]")];
			const reached = marks.filter((m) => m.tabIndex === 0).length;
			return { tile: tile.dataset["widget"], marks: Math.min(marks.length, 2), stops: reached };
		});
		// The number has two marks (its value and its period before), the table two rows.
		expect(tiles).toEqual([
			{ tile: "open", marks: 2, stops: 1 },
			{ tile: "byStatus", marks: 2, stops: 1 },
			{ tile: "revenue", marks: 0, stops: 0 },
		]);
	});

	it("keeps a tile's Rows and CSV in its one tab stop, the line after its data", async () => {
		render(
			<DashboardsProvider client={fakeClient([])} locale="en-US">
				<Dashboard id="default:acme" />
			</DashboardsProvider>,
		);
		await screen.findByRole("button", { name: /^open, 3\. Open what is behind it\.$/u });
		const tile = '.dd-tile[data-widget="byStatus"]';
		// Its marks, Rows and CSV, and the menu a narrow tile folds them into (which only the theme,
		// not read here, hides): past the column heads' sort buttons, the tile is one stop.
		const marks = [...document.querySelectorAll<HTMLElement>(`${tile} [data-roving]`)];
		expect(marks.filter((m) => m.matches(".dd-tile-rows:not(.dd-tile-more)"))).toHaveLength(2);
		expect(marks.filter((m) => m.tabIndex === 0)).toHaveLength(1);
		const data = [...document.querySelectorAll<HTMLElement>(`${tile} [data-roving][data-drill]`)];
		const last = data.at(-1) as HTMLElement;
		last.focus();
		fireEvent.keyDown(last, { key: "ArrowDown" });
		expect(document.activeElement?.getAttribute("aria-label")).toMatch(/^Rows behind/u);
		fireEvent.keyDown(document.activeElement as Element, { key: "ArrowRight" });
		expect(document.activeElement?.getAttribute("aria-label")).toMatch(/CSV/u);
		fireEvent.keyDown(document.activeElement as Element, { key: "Home", ctrlKey: true });
		expect(document.activeElement).toBe(data[0]);
	});
});
