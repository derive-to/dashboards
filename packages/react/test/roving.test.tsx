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
// and last, and the mark last moved to is the one Tab comes back to.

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
		answer: answer as never,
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

	it("goes to the first and last with Home and End, and stays put at either end", () => {
		table();
		const first = mark("Ada, Hours 12");
		first.focus();
		fireEvent.keyDown(first, { key: "End" });
		expect(document.activeElement).toBe(mark("Cy, Tasks 2"));
		fireEvent.keyDown(document.activeElement as Element, { key: "ArrowDown" });
		expect(document.activeElement).toBe(mark("Cy, Tasks 2"));
		fireEvent.keyDown(document.activeElement as Element, { key: "Home" });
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
});
