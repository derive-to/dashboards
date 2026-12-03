import type { ResultCell, ResultColumn } from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Dashboard, type DashboardsClient, DashboardsProvider } from "../src/index";
import { ENGLISH } from "../src/messages";
import { TableTile } from "../src/renderers/index";
import { ListTile } from "../src/renderers/list";
import { ROWS_FITTED } from "../src/renderers/table-measure";
import { doc, fakeClient } from "./fake";
import { rule, theme } from "./stylesheet";

afterEach(cleanup);

// A tile on a dashboard that is being read is as tall as what it holds: its renderer is told to
// fit, draws its first rows with a button for the rest, and says on its root that it sizes
// itself, which is what lets its row on the grid be as tall as it. While the dashboard is
// edited, and on a host's own page, a tile fills the box it is given.

const columns: ResultColumn[] = [
	{ id: "d1", role: "dimension", label: "Name", type: "string" },
	{ id: "m1", role: "measure", label: "Amount", type: "int" },
];

/** `count` rows named by their place, with Other and a total under them. */
const long = (count: number): ResultCell[][] => [
	...Array.from({ length: count }, (_, i): ResultCell[] => [`Row ${String(i)}`, i]),
	[{ mark: "other" }, 1],
	[{ mark: "all" }, 2],
];

const tableOf = (rows: ResultCell[][], fit: boolean) => (
	<TableTile
		answer={{ columns, rows } as never}
		widget={{ kind: "table", queries: {}, display: {} } as never}
		messages={ENGLISH}
		locale="en-US"
		{...(fit ? { fit } : {})}
	/>
);

const listOf = (rows: ResultCell[][], fit: boolean) => (
	<ListTile
		answer={{ columns, rows } as never}
		widget={{ kind: "list", queries: {}, display: {} } as never}
		messages={ENGLISH}
		locale="en-US"
		{...(fit ? { fit } : {})}
	/>
);

const names = () =>
	[...screen.getByRole("table").querySelectorAll("tbody tr")].map(
		(row) => row.children[0]?.textContent ?? "",
	);

describe("a table as tall as what it holds", () => {
	it("draws its first rows, with Other and the total still under them, and says it sizes itself", () => {
		render(tableOf(long(ROWS_FITTED + 5), true));
		// The button is where the rows not drawn would be: over Other and the total, which
		// count those rows too, so what is read down the table adds up.
		expect(names()).toEqual([
			...Array.from({ length: ROWS_FITTED }, (_, i) => `Row ${String(i)}`),
			"Show 5 more of 17 rows",
			"Other",
			"Total",
		]);
		expect(screen.getByRole("table").dataset["fit"]).toBe("content");
	});

	it("draws the rest at a press of its button, which then folds them back to the first", () => {
		render(tableOf(long(ROWS_FITTED + 5), true));
		const more = screen.getByRole("button", { name: "Show 5 more of 17 rows" });
		// A toggle says its state: folded, then drawn whole.
		expect(more.getAttribute("aria-expanded")).toBe("false");
		fireEvent.click(more);
		expect(names()).toHaveLength(ROWS_FITTED + 5 + 2 + 1);
		expect(screen.queryByRole("button", { name: /more of/u })).toBeNull();
		const fold = screen.getByRole("button", { name: "Show the first 12 rows only" });
		expect(fold.getAttribute("aria-expanded")).toBe("true");
		fireEvent.click(fold);
		expect(names()).toHaveLength(ROWS_FITTED + 2 + 1);
		expect(screen.getByRole("button", { name: "Show 5 more of 17 rows" })).toBeTruthy();
	});

	it("moves a keyboard to the first row it drew when its button goes: reading goes on from where it stopped", () => {
		render(tableOf(long(ROWS_FITTED + 5), true));
		const more = screen.getByRole("button", { name: "Show 5 more of 17 rows" });
		more.focus();
		fireEvent.click(more);
		const first = screen.getByRole("table").querySelectorAll("tbody tr")[ROWS_FITTED];
		expect(first?.children[0]?.textContent).toBe(`Row ${String(ROWS_FITTED)}`);
		expect(first?.contains(document.activeElement)).toBe(true);
	});

	it("draws a table of as many rows or fewer whole, with no button", () => {
		render(tableOf(long(ROWS_FITTED - 2), true));
		expect(names()).toHaveLength(ROWS_FITTED);
		expect(screen.queryByRole("button", { name: /more of/u })).toBeNull();
	});
});

describe("a table that fills its box", () => {
	it("draws the same rows whole, and does not say it sizes itself", () => {
		render(tableOf(long(ROWS_FITTED + 5), false));
		expect(names()).toHaveLength(ROWS_FITTED + 5 + 2);
		expect(screen.getByRole("table").dataset["fit"]).toBeUndefined();
	});
});

describe("a list as tall as what it holds", () => {
	it("draws its first rows and a button for the rest, and says it sizes itself", () => {
		const { container } = render(listOf(long(ROWS_FITTED + 3), true));
		expect(container.querySelectorAll("li")).toHaveLength(ROWS_FITTED);
		expect(container.querySelector("ul")?.dataset["fit"]).toBe("content");
		fireEvent.click(screen.getByRole("button", { name: "Show 3 more of 15 rows" }));
		expect(container.querySelectorAll("li")).toHaveLength(ROWS_FITTED + 3);
		fireEvent.click(screen.getByRole("button", { name: "Show the first 12 rows only" }));
		expect(container.querySelectorAll("li")).toHaveLength(ROWS_FITTED);
	});

	it("moves a keyboard to the first row it drew when its button goes, not back to its top", () => {
		const { container } = render(listOf(long(ROWS_FITTED + 3), true));
		const more = screen.getByRole("button", { name: "Show 3 more of 15 rows" });
		more.focus();
		fireEvent.click(more);
		const first = container.querySelectorAll("li")[ROWS_FITTED];
		expect(first?.textContent).toContain(`Row ${String(ROWS_FITTED)}`);
		expect(first?.contains(document.activeElement)).toBe(true);
	});

	it("that fills its box draws every row", () => {
		const { container } = render(listOf(long(ROWS_FITTED + 3), false));
		expect(container.querySelectorAll("li")).toHaveLength(ROWS_FITTED + 3);
		expect(container.querySelector("ul")?.dataset["fit"]).toBeUndefined();
	});
});

describe("a dashboard", () => {
	const client: DashboardsClient = {
		...fakeClient([]),
		getDashboard: (id) =>
			Promise.resolve({ id, version: 0, document: doc, can: { edit: true, manage: false } }),
		startDraft: () =>
			Promise.resolve({
				dashboardId: "default:acme",
				authorId: "u1",
				generation: 1,
				revision: 0,
				baseVersion: 0,
				doc,
				changes: [],
				steps: 0,
			}),
	};

	it("tells its tiles to fit while it is read and while it is edited", async () => {
		render(
			<DashboardsProvider client={client} locale="en-US">
				<Dashboard id="default:acme" />
			</DashboardsProvider>,
		);
		const table = await screen.findByRole("table");
		expect(table.dataset["fit"]).toBe("content");
		fireEvent.click(screen.getByRole("button", { name: "Edit" }));
		await screen.findByRole("button", { name: "Move Revenue" });
		expect((await screen.findByRole("table")).dataset["fit"]).toBe("content");
	});
});

/** Every rule of the theme on a dashboard's cell: its selector on one line, and what it declares. */
const cellRules = [
	...theme.matchAll(/\n\t+(\.dd-dashboard[^{}]*\.dd-cell[^{}]*) \{([^{}]*)\}/gu),
].map(([, selector = "", declares = ""]) => ({
	selector: selector.replaceAll(/\s+/gu, " "),
	declares,
}));

describe("the theme", () => {
	it("lets a cell whose tile sizes itself be as tall as that", () => {
		const fitted = rule('.dd-dashboard .dd-cell:has([data-fit="content"])');
		expect(fitted).toContain("contain: none;");
		expect(fitted).toContain("min-height: 0;");
	});

	// A cell is sized without looking at what it holds, so off the grid it has no height but one
	// it is given. The drill's modal gives a tile it draws at another width the page's height,
	// unless the cell says its height is its own. A chart over time, which fills its box, was
	// given none there and drawn at none, its title over the step over time's.
	it("says a cell's height is its own wherever it sizes the cell by what it holds", () => {
		const sizedByWhatItHolds = cellRules.filter((r) => r.declares.includes("contain: none;"));
		expect(sizedByWhatItHolds.map((r) => r.selector)).toEqual(
			expect.arrayContaining([
				'.dd-dashboard .dd-cell[data-kind="number"]:not([data-saved])',
				'.dd-dashboard .dd-cell:has([data-fit="content"])',
			]),
		);
		expect(sizedByWhatItHolds.length).toBeGreaterThanOrEqual(3);
		const silent = sizedByWhatItHolds.filter(
			(r) => !r.declares.includes("--dd-cell-height: auto;"),
		);
		expect(silent.map((r) => r.selector)).toEqual([]);
	});

	it("says it of no cell it sizes without looking inside", () => {
		const said = cellRules.filter((r) => r.declares.includes("--dd-cell-height"));
		const wrongly = said.filter((r) => !r.declares.includes("contain: none;"));
		expect(wrongly.map((r) => r.selector)).toEqual([]);
	});
});
