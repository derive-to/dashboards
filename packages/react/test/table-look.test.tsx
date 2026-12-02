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
			widget={{ kind: "table", queries: {}, display } as never}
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

/** The cell of a row under the column at a place, counting a cell that spans several as each of them. */
function cellAt(row: Element, at: number): HTMLElement | undefined {
	let place = 0;
	for (const cell of row.children) {
		const span = Number(cell.getAttribute("colspan") ?? 1);
		if (at < place + span) return cell instanceof HTMLElement ? cell : undefined;
		place += span;
	}
	return undefined;
}

/** Each body row's cell under a column, named by its header. */
function cellsOf(view: HTMLElement, label: string) {
	const at = [...view.querySelectorAll("thead th")].findIndex((th) => th.textContent === label);
	return [...view.querySelectorAll("tbody tr")].map((row) => cellAt(row, at));
}

/** Each bar drawn in a column of the table, by its row: how far it is filled and its tone. */
const bars = (label: string) =>
	cellsOf(screen.getByRole("table"), label).map((cell) => {
		const bar = cell?.querySelector<HTMLElement>(".dd-table-bar");
		return bar === null || bar === undefined
			? "none"
			: `${bar.style.getPropertyValue("--dd-fill")} ${bar.dataset.tone ?? ""}`;
	});

/** Each cell of a column, by its row: how deep it is shaded, or that it is plain. */
const shadesOf = (view: HTMLElement, label: string) =>
	cellsOf(view, label).map((cell) =>
		cell?.dataset.heat === "true" ? cell.style.getPropertyValue("--dd-heat") : "plain",
	);

/** A text of the table as the pointer comes over it, drawn in a width with the width it needs: its title after. */
function titleUnder(text: Element | null, widths: { needs: number; has: number }) {
	if (text === null) return "no text";
	Object.defineProperty(text, "scrollWidth", { configurable: true, value: widths.needs });
	Object.defineProperty(text, "clientWidth", { configurable: true, value: widths.has });
	fireEvent.pointerOver(text);
	return text.getAttribute("title");
}

/** Each badge of a table: its word and its tone. */
const badgesOf = (view: HTMLElement) =>
	[...view.querySelectorAll<HTMLElement>(".dd-badge")].map(
		(badge) => `${badge.textContent} ${badge.dataset.tone ?? ""}`,
	);

/** The rows of the table above with its total between two of them: a subtotal, which no sort may part from its rows. */
const [ONE = [], TWO = [], , , , TOTAL = []] = rows;
const SUBTOTALLED = [ONE, TOTAL, TWO];

it("explains a dot's bounds and total tick and identifies groups folded into Other", () => {
	table({ dots: ["c1"] });
	expect(screen.getByText(/Save rate scale/u).textContent).toContain(
		"Save rate scale 0–50% · All rows tick 30%",
	);
	expect(screen.getByText(/Save rate scale/u).textContent).toContain("4 groups shown");
});

it("places negative and positive dots on opposite ends of one signed scale", () => {
	const view = table({ dots: ["c1"] }, [
		["Loss", true, int(5), -20],
		["Gain", false, int(6), 20],
		[{ mark: "all" }, { mark: "all" }, int(11), -5],
	]);
	const dots = [...view.querySelectorAll<HTMLElement>('[data-form="dot"]')];
	expect(dots.slice(0, 2).map((dot) => dot.style.getPropertyValue("--dd-fill"))).toEqual([
		"0%",
		"100%",
	]);
	expect(dots[0]?.style.getPropertyValue("--dd-against")).toBe("37.5%");
	expect(screen.getByText(/Save rate scale/u).textContent).toContain("−20%–20%");
});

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
		const rooms = [...view.querySelectorAll<HTMLElement>(".dd-table-bar")].map((bar) =>
			bar.style.getPropertyValue("--dd-chars"),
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
		// Save rate is on one side of zero; a column on both is shaded in two hues (table-centred.test.tsx).
		const view = table({ heat: ["c1"] });
		const shades = shadesOf(view, "Save rate");
		expect(shades).toEqual(["1", "0.5", "plain", "0", "0.2", "plain"]);
		expect(view.querySelectorAll('tr[data-mark="all"] [data-heat]')).toHaveLength(0);
	});

	it("say yes and no as badges, and a missing value in the muted colour", () => {
		const view = table();
		const badges = badgesOf(view);
		expect(badges).toEqual(["Yes accent", "No neutral", "No neutral", "Yes accent"]);
		expect(
			[...view.querySelectorAll('[data-empty="true"]')].map((cell) => cell.textContent),
		).toEqual(["–", "No reason", "–"]);
	});

	it("give a text that is cut its whole self as its title when the pointer comes over it, and a text all in sight none", () => {
		const text = table().querySelector(".dd-table-text");
		expect(text?.hasAttribute("title")).toBe(false);
		expect(titleUnder(text, { needs: 200, has: 120 })).toBe("Too expensive");
		expect(titleUnder(text, { needs: 120, has: 120 })).toBeNull();
	});

	it("mark which fold a summary row is, and draw closer rows when a widget asks", () => {
		const view = table({ compact: true });
		const marks = [...view.querySelectorAll<HTMLElement>("tbody tr")].map(
			(row) => row.dataset.mark,
		);
		expect(marks).toEqual([undefined, undefined, undefined, undefined, "other", "all"]);
		expect(view.dataset.density).toBe("compact");
	});

	it("rule the row over the total in full, and no other", () => {
		const ruled = [...table().querySelectorAll<HTMLElement>("tbody tr")].map(
			(row) => row.dataset.rule,
		);
		expect(ruled).toEqual([undefined, undefined, undefined, undefined, "full", undefined]);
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
		// A column that is not sorted says nothing of it.
		expect([header(), order()]).toEqual([null, given]);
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
