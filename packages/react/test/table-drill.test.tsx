import { MAX_DRILL_ROWS } from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type TileDrill, tileDrill } from "../src/drill/props";
import { rowEntry } from "../src/drill/state";
import { formatCell } from "../src/format";
import { ENGLISH } from "../src/messages";
import { TableTile } from "../src/renderers/index";
import { rule } from "./stylesheet";

afterEach(cleanup);

const answer = {
	widgetId: "byAssignee",
	columns: [
		{ id: "d1", role: "dimension", label: "Assignee", type: "string", member: "task.assignee" },
		{ id: "m1", role: "measure", label: "Hours", type: "decimal" },
		{ id: "m2", role: "measure", label: "Tasks", type: "int" },
	],
	rows: [["Ada", { t: "decimal", v: "12.5" }, { t: "int", v: "3" }]],
	status: "complete",
	receipt: {},
} as const;

/** A drill that opens only when a line is named, as an answer of two lines asks. */
function namedOnly(opened: string[]): TileDrill {
	return {
		open: () => {
			// Not clicked here.
		},
		openAll: () => {
			// Not clicked here.
		},
		items: () => {
			// No items here.
		},
		props: (_row, entry) =>
			entry === undefined
				? undefined
				: {
						role: "button",
						tabIndex: -1,
						"aria-label": `open ${entry}`,
						"data-drill": "",
						"data-roving": "",
						onClick: () => {
							opened.push(entry);
						},
						onKeyDown: () => {
							// Not pressed here.
						},
					},
	};
}

describe("a table of two lines", () => {
	it("drills each value cell into its own line, since the row alone cannot say which", () => {
		const opened: string[] = [];
		render(
			<TableTile
				answer={answer as never}
				widget={{ kind: "table" } as never}
				messages={ENGLISH}
				locale="en-US"
				drill={namedOnly(opened)}
			/>,
		);
		fireEvent.click(screen.getByRole("button", { name: "open m2" }));
		fireEvent.click(screen.getByRole("button", { name: "open m1" }));
		expect(opened).toEqual(["m2", "m1"]);
	});
});

describe("a table drawn as cards whose cells open", () => {
	it("holds each cell's column name inside the button that opens it, so one box lays the name, the value and its bar on a line", () => {
		// A box too narrow for the columns, however they are drawn.
		vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(470);
		vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(300);
		render(
			<TableTile
				answer={answer as never}
				widget={{ kind: "table" } as never}
				messages={ENGLISH}
				locale="en-US"
				drill={namedOnly([])}
			/>,
		);
		vi.restoreAllMocks();
		expect(screen.getByRole("table").dataset["layout"]).toBe("cards");
		const hours = screen.getByRole("button", { name: "open m1" });
		expect([...hours.children].map((child) => child.className)).toEqual([
			"dd-table-label",
			"dd-table-value",
		]);
		// The name is for the eye: the button still says what it opens, and the cell holds nothing else.
		expect(hours.querySelector(".dd-table-label")?.getAttribute("aria-hidden")).toBe("true");
		expect(hours.parentElement?.children).toHaveLength(1);
		const mark = rule('.dd-table[data-layout="cards"] .dd-cell-mark');
		expect(mark).toMatch(/display: flex;/u);
		expect(mark).toMatch(/flex-wrap: wrap;/u);
		expect(mark).toMatch(/justify-content: space-between;/u);
	});
});

it("names the comparison action separately from the individual metric cells", () => {
	const opened: string[] = [];
	render(
		<TableTile
			answer={{ ...answer, rows: [...answer.rows, ["Bea", 3, 1]] } as never}
			widget={{
				kind: "table",
				title: "Hours",
				queries: {},
				display: { comparisons: { Ada: ["task.team"] } },
			}}
			messages={ENGLISH}
			drill={{
				...namedOnly(opened),
				compareGroups: () => () => {
					opened.push("compare");
				},
			}}
		/>,
	);
	expect(screen.getAllByRole("rowheader").map((th) => th.textContent)).toEqual(["Ada", "Bea"]);
	fireEvent.click(screen.getByRole("button", { name: /compare.*Ada|Ada.*compare/iu }));
	expect(opened).toEqual(["compare"]);
});

const planLabel = (row: Parameters<NonNullable<TileDrill["compareGroups"]>>[0]) =>
	formatCell(typeof row === "number" ? null : (row[1] ?? null));

it("names the full row when several groups share a comparison key", () => {
	const opened: string[] = [];
	const groups = {
		...answer,
		columns: [
			answer.columns[0],
			{ ...answer.columns[0], id: "d2", label: "Plan", member: "task.plan" },
			...answer.columns.slice(1),
		],
		rows: [
			["Ada", "Basic", 12, 3],
			["Ada", "Pro", 15, 2],
		],
	};
	render(
		<TableTile
			answer={groups as never}
			widget={{
				kind: "table",
				title: "Hours",
				queries: {},
				display: { comparisons: { Ada: ["task.team"] } },
			}}
			messages={ENGLISH}
			drill={{
				...namedOnly(opened),
				compareGroups: (row) => () => {
					opened.push(planLabel(row));
				},
			}}
		/>,
	);
	fireEvent.click(screen.getByRole("button", { name: /Ada.*Basic.*compare/iu }));
	fireEvent.click(screen.getByRole("button", { name: /Ada.*Pro.*compare/iu }));
	expect(opened).toEqual(["Basic", "Pro"]);
});

function requireCompare(drill: TileDrill | undefined) {
	if (!drill?.compareGroups) throw new Error("Fixture needs an open group comparison");
	return drill.compareGroups;
}

it("opens the first original row in its own period, even when equal rows are reused", () => {
	const current = answer.rows[0];
	const previous = [...current];
	const opened: string[][] = [];
	const drill = tileDrill({
		answer: {
			...answer,
			rows: [current, current],
			compare: { rows: [previous, previous, current] },
			drill: { answer: "now", execution: "exec", previous: { answer: "then" } },
		},
		format: { messages: ENGLISH },
		origin: { kind: "dashboard", dashboardId: "work", widgetId: "byAssignee", picks: {} },
		onDrill: (state) => {
			opened.push([...state.path]);
		},
	});
	const compare = requireCompare(drill);
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const view = { by: "comparison", member: "task.team" } as const;
	compare(current, view)?.();
	compare(previous, view)?.();
	compare(1, view)?.();
	expect(compare(2, view)).toBeUndefined();
	expect(compare(0.5, view)).toBeUndefined();
	expect(compare([...current], view)).toBeUndefined();
	expect(warn).toHaveBeenCalledWith(expect.stringContaining("index in answer.rows"));
	warn.mockRestore();
	expect(opened).toEqual([["now#0"], ["then#p0"], ["now#1"]]);
});

it.each([
	[false, "answer#1499"],
	[true, "answer#p1499"],
] as const)(
	"only offers rows the server sealed, including at the row cap (previous %s)",
	(previous, expected) => {
		const sealed = { answer: "answer" };
		expect(rowEntry(sealed, MAX_DRILL_ROWS - 1, previous)).toBe(expected);
		expect(rowEntry(sealed, MAX_DRILL_ROWS, previous)).toBeUndefined();
	},
);
