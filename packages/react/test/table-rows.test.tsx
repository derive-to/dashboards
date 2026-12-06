import type { ResultCell, ResultColumn } from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ENGLISH } from "../src/messages";
import { TableTile } from "../src/renderers/index";
import { drawnOf, ROWS_DRAWN } from "../src/renderers/table-measure";
import { rule } from "./stylesheet";

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

// The rows a table draws: each of the answer's rows once, whatever a viewer sorts by and
// however alike two rows read; the first of a long table with a button for the rest; cards
// where the columns do not fit; and bars and shading for entries named as the widget's query
// names them.

const columns: ResultColumn[] = [
	{ id: "d1", role: "dimension", label: "Name", type: "string" },
	{ id: "m1", role: "measure", label: "Amount", type: "int" },
	{ id: "m2", role: "measure", label: "Share", type: "float" },
];

/** A query that names its entries itself: the answer still names them by place. */
const OWN_IDS = {
	main: {
		source: "orders",
		dimensions: [{ id: "who", member: "name" }],
		measures: [
			{ id: "amount", measure: "amount" },
			{ id: "share", measure: "share" },
		],
	},
};

type Given = { rows: ResultCell[][]; display?: Record<string, unknown>; queries?: object };

/** The table tile of an answer. */
const tileOf = (answer: object, { display = {}, queries = {} }: Omit<Given, "rows"> = {}) => (
	<TableTile
		answer={answer as never}
		widget={{ kind: "table", queries, display } as never}
		messages={ENGLISH}
		locale="en-US"
	/>
);

/** The table tile of some rows. */
const tile = ({ rows, ...rest }: Given) => tileOf({ columns, rows }, rest);

/** Each body row as read: its name and its amount. */
/** The table's rows as read: its button's own row, over Other and the total, is not one of them. */
const read = () =>
	[...screen.getByRole("table").querySelectorAll("tbody tr:not(.dd-table-more-row)")].map(
		(row) => `${row.children[0]?.textContent ?? ""}${row.children[1]?.textContent ?? ""}`,
	);

/** The rows after each of some clicks on a column's header. */
function afterClicks(label: string, clicks: number) {
	const header = screen.getByRole("button", { name: label });
	return Array.from({ length: clicks }, () => {
		fireEvent.click(header);
		return read();
	});
}

/** A table of `count` rows, named by their place, with Other and a total under them. */
const long = (count: number): ResultCell[][] => [
	...Array.from({ length: count }, (_, i): ResultCell[] => [`Row ${String(i)}`, i, 0]),
	[{ mark: "other" }, 1, 0],
	[{ mark: "all" }, 2, 0],
];

/** Makes every box read as `inside` wide with `needs` of content in it. */
function boxOf(widths: { needs: number; inside: number }) {
	vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(widths.needs);
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(widths.inside);
}

/** Makes a table's box read as `inside` wide, its content as wide as the layout it is drawn in needs. */
function boxBy(widths: { columns: number; tight: number; inside: number }) {
	vi.restoreAllMocks();
	vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(function needs(
		this: HTMLElement,
	) {
		const drawn = this.querySelector<HTMLElement>("table")?.dataset["layout"];
		return drawn === "tight" ? widths.tight : widths.columns;
	});
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(widths.inside);
}

/**
 * A browser's box `inside` wide, around columns that need 900 as they are and 600 tighter; each
 * measure of the tighter layout notes the box it was drawn in.
 */
function noting(tried: number[], inside: number) {
	vi.restoreAllMocks();
	vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(function needs(
		this: HTMLElement,
	) {
		const tight = this.querySelector<HTMLElement>("table")?.dataset["layout"] === "tight";
		if (tight) tried.push(inside);
		return Math.max(inside, tight ? 600 : 900);
	});
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(inside);
}

/** What the table shows of its layout: whether it is cards, its sort buttons, the column names written in its first row, and what its cells say they are. */
const layout = () => {
	const table = screen.getByRole("table");
	return {
		cards: table.dataset.layout === "cards",
		sorts: screen.queryAllByRole("button").length,
		labels: [...table.querySelectorAll("tbody tr:first-child .dd-table-label")].map(
			(label) => label.textContent,
		),
		roles: new Set(
			[...table.querySelectorAll("tbody td")].map((cell) => cell.getAttribute("role")),
		),
	};
};

describe("a table's rows", () => {
	it("stay the answer's rows through every sort, two that read alike staying two", () => {
		const rows: ResultCell[][] = [
			["A", 3, 0],
			["A", 1, 0],
			["B", 2, 0],
			["C", 0, 0],
		];
		render(tile({ rows }));
		const phases = afterClicks("Amount", 9);
		expect(phases.map((phase) => phase.toSorted())).toEqual(
			Array.from({ length: 9 }, () => ["A1", "A3", "B2", "C0"]),
		);
		expect(phases.slice(0, 3)).toEqual([
			["A3", "B2", "A1", "C0"],
			["C0", "A1", "B2", "A3"],
			["A3", "A1", "B2", "C0"],
		]);
	});

	it("are all drawn up to a limit; past it the first are, with the folds under them, and a button draws more each press", () => {
		render(tile({ rows: long(2 * ROWS_DRAWN + 100) }));
		expect(read()).toHaveLength(ROWS_DRAWN + 2);
		expect(read().slice(-2)).toEqual(["Other1", "Total2"]);
		fireEvent.click(screen.getByRole("button", { name: "Show 100 more of 300 rows" }));
		expect(read()).toHaveLength(2 * ROWS_DRAWN + 2);
		fireEvent.click(screen.getByRole("button", { name: "Show 100 more of 300 rows" }));
		expect(read()).toHaveLength(2 * ROWS_DRAWN + 102);
		expect(screen.queryByRole("button", { name: /more of/u })).toBeNull();
	});

	it("give the first row just drawn the focus the button held, when the last press draws the last rows", () => {
		// Not the table's top: a keyboard goes on from where the rows stopped.
		render(tile({ rows: long(ROWS_DRAWN + 100) }));
		const more = screen.getByRole("button", { name: "Show 100 more of 200 rows" });
		more.focus();
		fireEvent.click(more);
		const first = screen.getByRole("table").querySelectorAll("tbody tr")[ROWS_DRAWN];
		expect(first?.contains(document.activeElement)).toBe(true);
		expect(document.activeElement).not.toBe(document.body);
	});

	it("are the first of the viewer's order, not of the answer's, when a long table is sorted", () => {
		render(tile({ rows: long(ROWS_DRAWN + 100) }));
		const [largest] = afterClicks("Amount", 1);
		expect(largest?.[0]).toBe(`Row ${String(ROWS_DRAWN + 99)}${String(ROWS_DRAWN + 99)}`);
	});

	it("draw a bar for a row a sort brings into sight, with its value written", () => {
		render(tile({ rows: long(ROWS_DRAWN + 100), display: { bars: ["m1"] } }));
		afterClicks("Amount", 1);
		const first = screen.getByRole("table").querySelector("tbody tr");
		expect(first?.querySelector(".dd-table-bar-value")?.textContent).toBe(String(ROWS_DRAWN + 99));
	});

	it("are drawn from the first again for another answer", () => {
		const view = render(tile({ rows: long(ROWS_DRAWN + 100) }));
		fireEvent.click(screen.getByRole("button", { name: "Show 100 more of 200 rows" }));
		view.rerender(tile({ rows: long(ROWS_DRAWN + 200) }));
		expect(read()).toHaveLength(ROWS_DRAWN + 2);
	});

	it("keep under the first rows only the Other and the total of the groups drawn, and the grand total", () => {
		// By month and plan: each month has its own Other and its own total, all after the
		// groups. Cut to two months' rows, the table keeps those two months' folds, not all six.
		const byMonth: ResultColumn[] = [
			{ id: "t", role: "dimension", label: "Month", type: "time", grain: "month" },
			{ id: "d1", role: "dimension", label: "Plan", type: "string" },
			{ id: "m1", role: "measure", label: "Amount", type: "int" },
		];
		const months = [
			"2026-01-01",
			"2026-02-01",
			"2026-03-01",
			"2026-04-01",
			"2026-05-01",
			"2026-06-01",
		];
		const rows: ResultCell[][] = [
			...months.flatMap((month): ResultCell[][] => [
				[month, "Pro", 10],
				[month, "Team", 11],
			]),
			...months.map((month): ResultCell[] => [month, { mark: "other" }, 1]),
			...months.map((month): ResultCell[] => [month, { mark: "all" }, 22]),
			[{ mark: "all" }, { mark: "all" }, 132],
		];
		const order = rows.map((_, place) => place);
		const drawn = drawnOf(order, rows, 4, byMonth).map((place) => rows[place]);
		expect(drawn).toEqual([
			["2026-01-01", "Pro", 10],
			["2026-01-01", "Team", 11],
			["2026-02-01", "Pro", 10],
			["2026-02-01", "Team", 11],
			["2026-01-01", { mark: "other" }, 1],
			["2026-02-01", { mark: "other" }, 1],
			["2026-01-01", { mark: "all" }, 22],
			["2026-02-01", { mark: "all" }, 22],
			[{ mark: "all" }, { mark: "all" }, 132],
		]);
	});

	it("keep Other and the total of a table with a calculated column: what a fold works out is not a group", () => {
		// A share of the whole: the total's is 100, which is no row's. It is a value, not a key.
		const shares: ResultColumn[] = [
			{ id: "d1", role: "dimension", label: "Plan", type: "string" },
			{ id: "m1", role: "measure", label: "Amount", type: "int" },
			{ id: "c1", role: "calc", label: "Share", type: "float" },
		];
		const rows: ResultCell[][] = [
			...Array.from({ length: 6 }, (_, i): ResultCell[] => [`P${String(i)}`, 10, 10]),
			[{ mark: "other" }, 40, 40],
			[{ mark: "all" }, 100, 100],
		];
		const order = rows.map((_, place) => place);
		const drawn = drawnOf(order, rows, 4, shares).map((place) => rows[place]?.[0]);
		expect(drawn).toEqual(["P0", "P1", "P2", "P3", { mark: "other" }, { mark: "all" }]);
	});

	it("draw the first rows of a table whose totals sit between its groups, each total under the rows it is of", () => {
		// Four months of three plans, each month's total after its rows, the grand total last.
		const byMonth: ResultColumn[] = [
			{ id: "t", role: "dimension", label: "Month", type: "time", grain: "month" },
			{ id: "d1", role: "dimension", label: "Plan", type: "string" },
			{ id: "m1", role: "measure", label: "Amount", type: "int" },
		];
		const months = ["2026-01-01", "2026-02-01", "2026-03-01", "2026-04-01"];
		const rows: ResultCell[][] = [
			...months.flatMap((month): ResultCell[][] => [
				[month, "Pro", 10],
				[month, "Team", 11],
				[month, "Starter", 12],
				[month, { mark: "all" }, 33],
			]),
			[{ mark: "all" }, { mark: "all" }, 132],
		];
		const order = rows.map((_, place) => place);
		// Five rows: January's three, and two of February's.
		const drawn = drawnOf(order, rows, 5, byMonth).map((place) => rows[place]);
		expect(drawn).toEqual([
			["2026-01-01", "Pro", 10],
			["2026-01-01", "Team", 11],
			["2026-01-01", "Starter", 12],
			["2026-01-01", { mark: "all" }, 33],
			["2026-02-01", "Pro", 10],
			["2026-02-01", "Team", 11],
			["2026-02-01", { mark: "all" }, 33],
			[{ mark: "all" }, { mark: "all" }, 132],
		]);
	});

	it("put the button after the last row drawn, wherever the totals sit, and count the rows as a reader does", () => {
		const months = ["2026-01-01", "2026-02-01", "2026-03-01", "2026-04-01", "2026-05-01"];
		const byMonth: ResultColumn[] = [
			{ id: "t", role: "dimension", label: "Month", type: "time", grain: "month" },
			{ id: "d1", role: "dimension", label: "Plan", type: "string" },
			{ id: "m1", role: "measure", label: "Amount", type: "int" },
		];
		const rows: ResultCell[][] = months.flatMap((month): ResultCell[][] => [
			[month, "Pro", 10],
			[month, "Team", 11],
			[month, "Starter", 12],
			[month, "Free", 13],
			[month, { mark: "all" }, 46],
		]);
		render(
			<TableTile
				answer={{ columns: byMonth, rows } as never}
				widget={{ kind: "table", title: "By month", queries: {} }}
				messages={ENGLISH}
				locale="en-US"
				fit
			/>,
		);
		// A row's class says what it is: none for a row, one for a total, one for the button's.
		const kinds = [...screen.getByRole("table").querySelectorAll("tbody tr")].map(
			(row) => row.className,
		);
		const month = ["", "", "", ""];
		// Twelve rows: January to March whole, each with its total under it; then the button,
		// where April's and May's rows would be.
		expect(kinds).toEqual([
			...month,
			"dd-table-summary",
			...month,
			"dd-table-summary",
			...month,
			"dd-table-more-row",
			"dd-table-summary",
		]);
		expect(screen.getByRole("button", { name: "Show 8 more of 20 rows" })).toBeTruthy();
	});

	it("are every row of a table at the limit", () => {
		const rows = long(ROWS_DRAWN - 2);
		const order = rows.map((_, place) => place);
		expect(drawnOf(order, rows, ROWS_DRAWN, columns)).toEqual(order);
		expect(drawnOf(order, rows, 10, columns)).toHaveLength(12);
	});
});

describe("a group that is a number", () => {
	it("keeps its column's side when a row has none: the words sit under the numbers, not across from them", () => {
		const months: ResultColumn[] = [
			{ id: "d1", role: "dimension", label: "Pause months", type: "int" },
			{ id: "m1", role: "measure", label: "Sessions", type: "int" },
		];
		render(
			<TableTile
				answer={
					{
						columns: months,
						rows: [
							[1, 152],
							[null, 116],
						],
					} as never
				}
				widget={{ kind: "table", title: "Saves", queries: {} }}
				messages={ENGLISH}
				locale="en-US"
			/>,
		);
		const [one, none] = [
			...screen.getByRole("table").querySelectorAll<HTMLElement>("tbody tr > :first-child"),
		];
		expect(one?.dataset["numeric"]).toBe("true");
		expect(none?.textContent).toBe("No pause months");
		expect(none?.dataset["numeric"]).toBe("true");
		expect(none?.dataset["empty"]).toBe("true");
	});
});

describe("a group with no value, in a column that is not the row's name", () => {
	const offers: ResultColumn[] = [
		{ id: "d1", role: "dimension", label: "Offer type", type: "string" },
		{ id: "d2", role: "dimension", label: "Coupon", type: "string" },
		{ id: "d3", role: "dimension", label: "Pause months", type: "int" },
		{ id: "m1", role: "measure", label: "Sessions", type: "int" },
	];
	const saves = (
		<TableTile
			answer={
				{
					columns: offers,
					rows: [
						["Pause", null, 1, 152],
						["Discount", "HALF_OFF_1M", null, 116],
						[null, null, null, 7],
					],
				} as never
			}
			widget={{ kind: "table", title: "Saves", queries: {} }}
			messages={ENGLISH}
			locale="en-US"
		/>
	);
	/** A cell as the eye reads it, what a screen reader is told, and its title. */
	const told = (cell: Element | undefined) => ({
		seen: cell?.querySelector('[aria-hidden="true"]')?.textContent ?? cell?.textContent,
		said: cell?.querySelector(".dd-sr-only")?.textContent,
		title: cell?.getAttribute("title") ?? undefined,
	});
	const cells = (row: number) => [
		...screen
			.getByRole("table")
			.querySelectorAll<HTMLElement>(`tbody tr:nth-child(${String(row + 1)}) > *`),
	];

	it("is a quiet dash, so the words do not repeat down the column; they are still said, and a pointer away", () => {
		render(saves);
		expect(cells(0).map((cell) => told(cell))).toEqual([
			{ seen: "Pause" },
			{ seen: "–", said: "No coupon", title: "No coupon" },
			{ seen: "1" },
			{ seen: "152" },
		]);
		expect(told(cells(1)[2])).toEqual({
			seen: "–",
			said: "No pause months",
			title: "No pause months",
		});
		expect(cells(1)[2]?.dataset["empty"]).toBe("true");
	});

	it("keeps its words where it is the row's name: a row needs one", () => {
		render(saves);
		expect(told(cells(2)[0])).toEqual({ seen: "No offer type" });
	});
});

describe("a table whose columns do not fit its tile", () => {
	const answer = { columns, rows: long(2) };

	it("is drawn as cards, each cell naming its column and no header left to click; with room again it is columns", () => {
		boxOf({ needs: 470, inside: 300 });
		const view = render(tileOf(answer));
		expect(layout()).toEqual({
			cards: true,
			sorts: 0,
			labels: ["Name", "Amount", "Share"],
			roles: new Set(["cell"]),
		});
		boxOf({ needs: 470, inside: 470 });
		view.rerender(tileOf(answer));
		expect(layout()).toEqual({ cards: false, sorts: 3, labels: [], roles: new Set([null]) });
	});

	it("is first drawn tighter, still in columns with its headers to click, and keeps that when it then fits", () => {
		boxBy({ columns: 470, tight: 400, inside: 426 });
		const view = render(tileOf(answer));
		expect(screen.getByRole("table").dataset.layout).toBe("tight");
		expect(layout()).toEqual({ cards: false, sorts: 3, labels: [], roles: new Set([null]) });
		// With room for its columns as they are, it is drawn plainly again.
		boxBy({ columns: 470, tight: 400, inside: 470 });
		view.rerender(tileOf(answer));
		expect(screen.getByRole("table").dataset.layout).toBeUndefined();
	});

	it("gives up its columns only when even tighter they do not fit", () => {
		boxBy({ columns: 470, tight: 440, inside: 426 });
		render(tileOf(answer));
		expect(screen.getByRole("table").dataset.layout).toBe("cards");
	});

	it("tries tighter however much wider the columns are: long words that break save more than any share", () => {
		// Offer type, Region, Count with long regions: 510 as columns, 340 once their words break.
		// Tighter was tried only for columns up to a third too wide, so this table became cards.
		boxBy({ columns: 510, tight: 340, inside: 340 });
		render(tileOf(answer));
		expect(screen.getByRole("table").dataset.layout).toBe("tight");
	});

	it("draws tighter once to find out, not again in every box it then has", () => {
		const tried: number[] = [];
		const box = (inside: number) => {
			noting(tried, inside);
		};
		box(426);
		const view = render(tileOf(answer));
		expect(screen.getByRole("table").dataset.layout).toBe("cards");
		expect(new Set(tried)).toEqual(new Set([426]));
		// Narrower and wider boxes that still cannot hold 600: what is known says so, with no draw.
		box(380);
		view.rerender(tileOf(answer));
		box(560);
		view.rerender(tileOf(answer));
		expect(screen.getByRole("table").dataset.layout).toBe("scroll");
		expect(new Set(tried)).toEqual(new Set([426]));
	});

	it("comes back from cards to tighter columns when the box has the room they took", () => {
		boxBy({ columns: 470, tight: 440, inside: 426 });
		const view = render(tileOf(answer));
		boxBy({ columns: 470, tight: 440, inside: 450 });
		view.rerender(tileOf(answer));
		expect(screen.getByRole("table").dataset.layout).toBe("tight");
	});

	it("lets a tighter table's column names break over lines and shortens its bars", () => {
		expect(rule('.dd-table[data-layout="tight"] thead th')).toMatch(/white-space: normal;/u);
		expect(rule('.dd-table[data-layout="tight"] .dd-table-bar-track')).toMatch(
			/inline-size: \d+px;/u,
		);
	});

	it.each([
		[479, "cards"],
		[480, "scroll"],
	])("is drawn, in a box %i wide, as %s", (inside, fit) => {
		boxOf({ needs: 900, inside });
		render(tileOf(answer));
		expect(screen.getByRole("table").dataset.layout).toBe(fit);
	});

	it("keeps its columns in a tile that is not narrow, and says it scrolls sideways", () => {
		boxOf({ needs: 900, inside: 600 });
		render(tileOf(answer));
		expect(screen.getByRole("table").dataset.layout).toBe("scroll");
		expect(layout()).toEqual({ cards: false, sorts: 3, labels: [], roles: new Set([null]) });
	});

	it("stays cards while its box is narrower than the columns were, tighter too", () => {
		// Too narrow by far at first, so tighter was not tried; then nearly wide enough, where it
		// is tried and still does not fit.
		boxBy({ columns: 470, tight: 465, inside: 300 });
		const view = render(tileOf(answer));
		boxBy({ columns: 470, tight: 465, inside: 460 });
		view.rerender(tileOf(answer));
		expect(layout().cards).toBe(true);
	});

	it("is measured afresh, as columns, for another answer", () => {
		boxOf({ needs: 500, inside: 300 });
		const view = render(tileOf(answer));
		boxOf({ needs: 280, inside: 300 });
		view.rerender(tileOf({ columns, rows: long(1) }));
		expect(layout().cards).toBe(false);
	});
});

describe("a table's bars and shading", () => {
	it("are drawn for entries named as the widget's query names them, as for ones named by their place", () => {
		const rows: ResultCell[][] = [
			["A", 3, 0.5],
			["B", 6, 1],
		];
		const display = { bars: ["amount"], heat: ["share"] };
		const drawn = () => ({
			bars: screen.getByRole("table").querySelectorAll(".dd-table-bar").length,
			shaded: screen.getByRole("table").querySelectorAll('[data-heat="true"]').length,
		});
		render(tile({ rows, display, queries: OWN_IDS }));
		expect(drawn()).toEqual({ bars: 2, shaded: 2 });
		cleanup();
		render(tile({ rows, display: { bars: ["m1"], heat: ["m2"] }, queries: OWN_IDS }));
		expect(drawn()).toEqual({ bars: 2, shaded: 2 });
	});
});

/**
 * A box as a browser measures one: what is in it never reads narrower than the box, so a table
 * that fits reads as wide as its box, whatever its columns need.
 */
function browserBox(needs: { columns: number; tight: number }, inside: number) {
	vi.restoreAllMocks();
	vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(function wide(
		this: HTMLElement,
	) {
		const drawn = this.querySelector<HTMLElement>("table")?.dataset["layout"];
		return Math.max(inside, drawn === "tight" ? needs.tight : needs.columns);
	});
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(inside);
}

describe("law: a table's layout is its box's width's alone", () => {
	// Columns that need 511 as they are and 430 tighter, in boxes either side of each.
	const NEEDS = { columns: 511, tight: 430 };
	const WIDTHS = [300, 420, 440, 505, 520, 700];
	const answer = { columns, rows: long(2) };
	const drawnAs = () => screen.getByRole("table").dataset["layout"] ?? "columns";

	/** The layout in a box first drawn at this width. */
	const alone = (inside: number) => {
		browserBox(NEEDS, inside);
		render(tileOf(answer));
		const fit = drawnAs();
		cleanup();
		return fit;
	};

	/** The layout at the last of some widths, the box having had each before it in turn. */
	const after = (path: readonly number[]) => {
		browserBox(NEEDS, path[0] ?? 0);
		const view = render(tileOf(answer));
		for (const inside of path.slice(1)) {
			browserBox(NEEDS, inside);
			view.rerender(tileOf(answer));
		}
		const fit = drawnAs();
		cleanup();
		return fit;
	};

	/** Whether a box that had two widths before its last is drawn another way than one first drawn at the last. */
	const differs = (path: { first: number; second: number; last: number }) =>
		after([path.first, path.second, path.last]) !== alone(path.last);

	it("is, at each width, what the columns' own needs say", () => {
		expect(WIDTHS.map((inside) => alone(inside))).toEqual([
			"cards",
			"cards",
			"tight",
			"tight",
			"columns",
			"columns",
		]);
	});

	it("is the same whichever widths the box had before: wider, narrower, or both", () => {
		const paths = WIDTHS.flatMap((first) =>
			WIDTHS.flatMap((second) => WIDTHS.map((last) => [first, second, last] as const)),
		);
		const differing = paths.filter(([first, second, last]) => differs({ first, second, last }));
		expect(differing.slice(0, 5)).toEqual([]);
	});
});
