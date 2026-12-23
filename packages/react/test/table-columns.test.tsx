import { type Doc, type ResultColumn, reduceAll, type TileLine } from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { csvOf } from "../src/export/csv";
import { Dashboard, DashboardsProvider } from "../src/index";
import { ENGLISH } from "../src/messages";
import { answerAsShown } from "../src/renderers/table-columns";
import { doc, receipt } from "./fake";
import { draftClient } from "./fake-draft";
import { META } from "./fixtures";

afterEach(cleanup);

// The columns of the library's table, changed from their headings: what each step saves, and
// what is asked of the server for it.

const columns: ResultColumn[] = [
	{ id: "d1", role: "dimension", label: "Status", type: "string" },
	{ id: "m1", role: "measure", label: "Tasks", type: "int" },
	{ id: "m2", role: "measure", label: "Hours logged", type: "decimal" },
];
const start: Doc = {
	...doc,
	controls: [],
	widgets: {
		t: {
			kind: "table",
			title: "Work",
			queries: {
				main: {
					kind: "aggregate",
					source: "task",
					measures: [
						{ id: "tasks", measure: "task.count" },
						{ id: "hours", measure: "task.hours" },
					],
					dimensions: [{ id: "status", member: "task.status" }],
				},
			},
		},
	},
	tabs: [{ id: "main", title: "Main", layout: [{ widget: "t", x: 0, y: 0, w: 12, h: 6 }] }],
};
const answer = {
	widgetId: "t",
	columns,
	rows: [["done", { t: "int" as const, v: "7" }, { t: "decimal" as const, v: "12.500000" }]],
	status: "complete" as const,
	receipt,
};

function page() {
	const fake = draftClient(start);
	const asked: number[] = [];
	const tiles = async function* tiles(): AsyncGenerator<TileLine> {
		asked.push(1);
		await Promise.resolve();
		yield { i: 0, ok: true, result: answer };
		yield { done: true };
	};
	render(
		<DashboardsProvider
			client={{ ...fake.client, tiles, meta: () => Promise.resolve(META) }}
			locale="en-US"
		>
			<Dashboard id="default:acme" startEditing />
		</DashboardsProvider>,
	);
	const table = () => {
		const outcome = reduceAll(start, fake.applied.flat());
		if (!outcome.ok) throw new Error(outcome.issue.message);
		return outcome.doc.widgets["t"];
	};
	return { ...fake, asked, table };
}

const open = async (column: string) => {
	fireEvent.click(await screen.findByRole("button", { name: `${column}, column options` }));
	return screen.findByRole("dialog", { name: `${column}, column options` });
};
const step = async (column: string, name: string) => {
	const menu = within(await open(column));
	fireEvent.click(await menu.findByRole("button", { name }));
};
const headings = () =>
	screen.getAllByRole("columnheader").map((heading) => heading.textContent.trim());

/** What a fixture is known to have. */
function given<T>(value: T | undefined): T {
	if (value === undefined) throw new Error("The fixture lacks it");
	return value;
}

describe("a column's menu", () => {
	it("hides, brings back and moves a column, and asks for no rows", async () => {
		const { applied, asked, table } = page();
		await screen.findByRole("button", { name: "Tasks, column options" });
		const before = asked.length;
		await step("Tasks", "Hide");
		await waitFor(() => {
			expect(headings()).toEqual(["Status", "Hours logged"]);
		});
		expect(table()?.display).toEqual({ columnSettings: { tasks: { hidden: true } } });
		await step("Hours logged", "Show Tasks");
		await waitFor(() => {
			expect(headings()).toEqual(["Status", "Tasks", "Hours logged"]);
		});
		await step("Hours logged", "Move left");
		await waitFor(() => {
			expect(headings()).toEqual(["Status", "Hours logged", "Tasks"]);
		});
		expect(table()?.display).toMatchObject({ columnOrder: ["status", "hours", "tasks"] });
		expect(applied).toHaveLength(3);
		expect(asked).toHaveLength(before);
	});

	it("offers a column only what it can have: no decimals for words, no step past an end", async () => {
		page();
		const words = within(await open("Status"));
		expect(words.queryByText("Decimals")).toBeNull();
		expect(words.getByRole("button", { name: "Move left" }).getAttribute("aria-disabled")).toBe(
			"true",
		);
		fireEvent.click(screen.getByRole("button", { name: "Status, column options" }));
		const numbers = within(await open("Hours logged"));
		expect(numbers.getByText("Decimals")).toBeTruthy();
	});

	it("sorts by asking the server, and says so in the query", async () => {
		const { asked, table } = page();
		await screen.findByRole("button", { name: "Tasks, column options" });
		const before = asked.length;
		await step("Tasks", "Sort highest first");
		await waitFor(() => {
			expect(asked.length).toBeGreaterThan(before);
		});
		expect(table()?.queries["main"]).toMatchObject({ order: [{ by: "tasks", dir: "desc" }] });
	});

	it("takes a measure out of the query, with what was set for it", async () => {
		const { table } = page();
		await step("Hours logged", "Move left");
		await step("Tasks", "Hide");
		await step("Hours logged", "Show Tasks");
		await step("Tasks", "Remove");
		await waitFor(() => {
			expect(table()?.queries["main"]).toMatchObject({ measures: [{ id: "hours" }] });
		});
		expect(table()?.display).not.toHaveProperty("columnSettings.tasks");
		expect(table()?.display).not.toMatchObject({
			columnOrder: expect.arrayContaining(["tasks"]),
		});
	});

	it("renames a column in one step however it is typed", async () => {
		const { applied, table } = page();
		const field = within(await open("Tasks")).getByRole("textbox", { name: "Name" });
		for (const value of ["D", "Do", "Done"]) fireEvent.change(field, { target: { value } });
		await waitFor(() => {
			expect(applied).toHaveLength(1);
		});
		expect(table()?.display).toEqual({ columnSettings: { tasks: { label: "Done" } } });
	});
});

describe("a table's file", () => {
	it("has the columns in sight, in their order and by their names", () => {
		const widget = given(start.widgets["t"]);
		const shown = answerAsShown(answer, {
			...widget,
			display: {
				columnSettings: { tasks: { hidden: true }, hours: { label: "Time" } },
				columnOrder: ["status", "hours", "tasks"],
			},
		});
		expect(csvOf(shown, ENGLISH)).toMatch(/^\uFEFF?"?Status"?,"?Time"?\r?\n"?done"?,/u);
	});
});
