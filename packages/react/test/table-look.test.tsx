import type { ResultCell, ResultColumn } from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ENGLISH } from "../src/messages";
import { TableTile } from "../src/renderers/index";

afterEach(cleanup);

// What a table draws beyond its words and numbers, one case for each: a bar beside a value, a
// shaded cell, yes and no as badges, a value that is missing, closer rows, and a header that
// sorts its column.

const columns: ResultColumn[] = [
	{ id: "d1", role: "dimension", label: "Reason", type: "string" },
	{ id: "d2", role: "dimension", label: "Annual", type: "boolean" },
	{ id: "m1", role: "measure", label: "Sessions", type: "int" },
	{ id: "c1", role: "calc", label: "Save rate", type: "decimal", format: "percent" },
];
const int = (v: number): ResultCell => ({ t: "int", v: String(v) });
const rows: ResultCell[][] = [
	["Too expensive", true, int(200), 50],
	["Not using it", false, int(100), 25],
	["Refund", false, int(-50), null],
	[null, true, null, 0],
	[{ mark: "other" }, { mark: "other" }, int(400), 10],
	[{ mark: "all" }, { mark: "all" }, int(650), 30],
];

/** The table of the rows above, with the display options given. */
function table(display: Record<string, unknown> = {}, given: ResultCell[][] = rows) {
	render(
		<TableTile
			answer={{ columns, rows: given } as never}
			widget={{ kind: "table", display } as never}
			messages={ENGLISH}
			locale="en-US"
		/>,
	);
	return screen.getByRole("table");
}

/** The body rows' first cells, as read. */
const firsts = () =>
	within(screen.getByRole("table"))
		.getAllByRole("row")
		.slice(1)
		.map((row) => row.firstElementChild?.textContent);

/** Each bar drawn in a column of the table, by its row: how far it is filled and its tone. */
const bars = (label: string) =>
	[...screen.getByRole("table").querySelectorAll<HTMLElement>(`td[data-label="${label}"]`)].map(
		(cell) => {
			const fill = cell.querySelector<HTMLElement>(".dd-table-bar-fill");
			return fill === null
				? "none"
				: `${fill.style.getPropertyValue("--dd-fill")} ${fill.dataset.tone ?? ""}`;
		},
	);

/** Each cell of a column, by its row: how deep it is shaded, or that it is plain. */
const shadesOf = (view: HTMLElement, label: string) =>
	[...view.querySelectorAll<HTMLElement>(`td[data-label="${label}"]`)].map((cell) =>
		cell.dataset.heat === "true" ? cell.style.getPropertyValue("--dd-heat") : "plain",
	);

/** Each badge of a table: its word and its tone. */
const badgesOf = (view: HTMLElement) =>
	[...view.querySelectorAll<HTMLElement>(".dd-badge")].map(
		(badge) => `${badge.textContent} ${badge.dataset.tone ?? ""}`,
	);

/** The rows of the table above with its total between two of them: a subtotal, which no sort may part from its rows. */
const [ONE = [], TWO = [], , , , TOTAL = []] = rows;
const SUBTOTALLED = [ONE, TOTAL, TWO];

describe("a table's bars", () => {
	it("are as long as each value's size beside the column's largest, Other's in grey and one below zero in the warning tone; a row with no value has none, nor has the total", () => {
		table({ bars: ["m1"] });
		expect(bars("Sessions")).toEqual([
			"50% series",
			"25% series",
			"12.5% negative",
			"none",
			"100% other",
			"none",
		]);
	});

	it("measure a rate against the whole, and are drawn in no total row", () => {
		const view = table({ bars: ["c1", "m1"] });
		expect(bars("Save rate")).toEqual([
			"50% series",
			"25% series",
			"none",
			"0% series",
			"10% other",
			"none",
		]);
		expect(view.querySelectorAll('tr[data-mark="all"] .dd-table-bar')).toHaveLength(0);
	});

	it("keep every number of a column the room of its longest, so the bars start on one line", () => {
		const view = table({ bars: ["m1"] });
		const rooms = [...view.querySelectorAll<HTMLElement>(".dd-table-bar-value")].map((value) =>
			value.style.getPropertyValue("--dd-chars"),
		);
		expect(new Set(rooms)).toEqual(new Set(["3"]));
	});

	it("are drawn for no column a widget does not name, nor for a column of words", () => {
		const view = table({ bars: ["d1", "nothing"] });
		expect(view.querySelectorAll(".dd-table-bar")).toHaveLength(0);
	});
});

describe("a table's cells", () => {
	it("are shaded by where their value stands between the column's least and most, in a column a widget asks to shade; the total and a missing value are left plain", () => {
		const view = table({ heat: ["m1"] });
		const shades = shadesOf(view, "Sessions");
		expect(shades).toEqual(["0.56", "0.33", "0", "plain", "1", "plain"]);
		expect(view.querySelectorAll('tr[data-mark="all"] [data-heat]')).toHaveLength(0);
	});

	it("say yes and no as badges, a missing value in the muted colour, and words on one line with their whole text as their title", () => {
		const view = table();
		const badges = badgesOf(view);
		expect(badges).toEqual(["Yes accent", "No neutral", "No neutral", "Yes accent"]);
		expect(
			[...view.querySelectorAll('[data-empty="true"]')].map((cell) => cell.textContent),
		).toEqual(["–", "No reason", "–"]);
		expect(view.querySelector(".dd-table-text")?.getAttribute("title")).toBe("Too expensive");
	});

	it("mark which fold a summary row is, and draw closer rows when a widget asks", () => {
		const view = table({ compact: true });
		const marks = [...view.querySelectorAll<HTMLElement>("tbody tr")].map(
			(row) => row.dataset.mark,
		);
		expect(marks).toEqual([undefined, undefined, undefined, undefined, "other", "all"]);
		expect(view.dataset.density).toBe("compact");
	});
});

describe("a table's header", () => {
	it("sorts its column for the viewer: largest first, then smallest first, then the answer's order, the folds staying under", () => {
		table();
		const sessions = screen.getByRole("button", { name: "Sessions" });
		const header = () =>
			screen.getByRole("columnheader", { name: "Sessions" }).getAttribute("aria-sort");
		const order = () => firsts().join("|");
		const given = order();
		fireEvent.click(sessions);
		expect([header(), order()]).toEqual([
			"descending",
			"Too expensive|Not using it|Refund|No reason|Other|Total",
		]);
		fireEvent.click(sessions);
		expect([header(), order()]).toEqual([
			"ascending",
			"Refund|Not using it|Too expensive|No reason|Other|Total",
		]);
		fireEvent.click(sessions);
		expect([header(), order()]).toEqual(["none", given]);
	});

	it("says what a click does, and is plain words where the rows cannot be sorted", () => {
		table();
		expect(screen.getByRole("button", { name: "Reason" }).getAttribute("title")).toBe(
			"Sort by Reason",
		);
		cleanup();
		table({}, SUBTOTALLED);
		expect(screen.queryAllByRole("button")).toEqual([]);
		expect(screen.getByRole("columnheader", { name: "Reason" }).hasAttribute("aria-sort")).toBe(
			false,
		);
	});
});
