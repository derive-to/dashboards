import type { TileAnswer } from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { tileDrill } from "../src/drill/props";
import { ENGLISH } from "../src/messages";
import { TableTile } from "../src/renderers/index";

afterEach(cleanup);

// A drillable table stays a table to a screen reader: every row a row, every cell a cell or a
// header, its headers naming it. What opens is a button inside the cell, never the cell (or the
// row) made a button, which would take its table role away (ARIA: a role replaces the
// element's own).

// SAFETY: a receipt is not read by a table's cells.
const receipt = {} as TileAnswer["receipt"];

/** Share of tasks by status: two lines, so each value cell drills its own. */
const twoLines: TileAnswer = {
	widgetId: "share",
	columns: [
		{ id: "d1", role: "dimension", label: "Status", type: "string", member: "task.status" },
		{ id: "m1", role: "measure", label: "Tasks", type: "int" },
		{ id: "c1", role: "calc", label: "Share", type: "float", format: "percent", fraction: true },
	],
	rows: [
		["Open", 12, 0.6],
		["Done", 8, 0.4],
	],
	status: "complete",
	receipt,
	drill: { execution: "e", answer: "a" },
};

/** Tasks by status: one line, so the whole row drills. */
const oneLine: TileAnswer = {
	...twoLines,
	columns: twoLines.columns.slice(0, 2),
	rows: twoLines.rows.map((row) => row.slice(0, 2)),
};

function drawn(answer: TileAnswer, opened: string[][]) {
	const drill = tileDrill({
		answer,
		format: { messages: ENGLISH, locale: "en-US" },
		origin: { kind: "dashboard", dashboardId: "d", widgetId: answer.widgetId, picks: {} },
		onDrill: (state) => {
			opened.push([...state.path]);
		},
	});
	return render(
		<TableTile
			answer={answer}
			widget={{ kind: "table", title: "Share of tasks by status", queries: {} }}
			messages={ENGLISH}
			locale="en-US"
			{...(drill === undefined ? {} : { drill })}
		/>,
	);
}

/** An element the test needs, refused when it is not there. */
function present<T extends Element>(element: T | undefined): T {
	if (element === undefined) throw new TypeError("Not drawn.");
	return element;
}

describe("a drillable table", () => {
	it.each([
		["each value cell drills", twoLines, 4],
		["the whole row drills", oneLine, 2],
	] as const)("keeps every row and cell in the tree where %s", (_case, answer, marks) => {
		const opened: string[][] = [];
		const { container } = drawn(answer, opened);
		// No table element is a button: rows stay rows, cells stay cells.
		expect(container.querySelectorAll("tr[role], td[role], th[role]")).toHaveLength(0);
		const rows = screen.getAllByRole("row");
		expect(rows).toHaveLength(3);
		const open = present(rows[1]);
		expect(within(open).getByRole("rowheader").textContent).toContain("Open");
		expect(within(open).getAllByRole("cell")).toHaveLength(answer.columns.length - 1);
		// What opens is a button inside a cell, named as before, and one tab stop for the table.
		const buttons = container.querySelectorAll("tbody :is(td, th) > button[data-roving]");
		expect(buttons).toHaveLength(marks);
		const first = present(buttons[0]);
		expect(first.getAttribute("aria-label")).toContain("Open");
		fireEvent.click(first);
		expect(opened).toHaveLength(1);
		fireEvent.keyDown(first, { key: "Enter" });
		expect(opened).toHaveLength(2);
	});
});

describe("a total row's mark", () => {
	it("says Total once, not once for each group it folds", () => {
		const columns = [
			{ id: "d0", role: "dimension", label: "Team", type: "string", member: "task.team" },
			...twoLines.columns,
		] as const;
		const total = { mark: "all" } as const;
		const drill = tileDrill({
			answer: { ...twoLines, columns, rows: [[total, total, 20, 1]] },
			format: { messages: ENGLISH, locale: "en-US" },
			origin: { kind: "dashboard", dashboardId: "d", widgetId: "share", picks: {} },
			onDrill: () => {},
		});
		expect(drill?.props(0, "c1")?.["aria-label"]).toBe(
			"Total, Share 100%. Open what is behind it.",
		);
	});
});
