import type { ResultCell, ResultColumn } from "@derive-to/dashboards-core";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ENGLISH } from "../src/messages";
import { TableTile } from "../src/renderers/index";

afterEach(cleanup);

// A table over time and the whole, one case for each thing it draws beyond its numbers: a row
// for each group and none for a bucket, a small chart of a row's buckets, a part inside its
// whole, a dot against the total, and how a value moved against the period before.

const columns: ResultColumn[] = [
	{ id: "t", role: "time", label: "Week", type: "time", grain: "week" },
	{ id: "d1", role: "dimension", label: "Offer", type: "string" },
	{ id: "m1", role: "measure", label: "Shown", type: "int", additive: true },
	{ id: "m2", role: "measure", label: "Accepted", type: "int", additive: true },
	{
		id: "m3",
		role: "measure",
		label: "Acceptance rate",
		type: "float",
		format: "percent",
		fraction: true,
		additive: false,
		better: "higher",
	},
];
const [FIRST, SECOND, THIRD] = ["2026-08-17", "2026-08-24", "2026-08-31"];
const ALL = { mark: "all" } as const;
const rows: ResultCell[][] = [
	[FIRST, "Discount", 100, 30, 0.3],
	[SECOND, "Discount", 50, 10, 0.2],
	[THIRD, "Discount", 50, 18, 0.36],
	[FIRST, "Pause", 20, 2, 0.1],
	[THIRD, "Pause", 80, 8, 0.1],
];
const whole: ResultCell[][] = [
	["Discount", 200, 58, 0.288],
	["Pause", 100, 10, 0.1],
	[ALL, 300, 68, 0.2267],
];
const before: ResultCell[][] = [
	["Discount", 180, 54, 0.3],
	["Pause", 90, 9, 0.1],
	[ALL, 270, 63, 0.2333],
];
const answer = {
	columns,
	rows,
	time: {
		grain: "week",
		buckets: [FIRST, SECOND, THIRD].map((label) => ({
			label,
			from: `${label}T00:00:00Z`,
			to: `${label}T00:00:00Z`,
		})),
	},
	whole: { rows: whole },
	compare: { rows: [], whole: { rows: before } },
};

/** The table of the answer above, with the display options given. */
function table(display: Record<string, unknown>, given: object = answer) {
	render(
		<TableTile
			answer={given as never}
			widget={{ kind: "table", queries: {}, display } as never}
			messages={ENGLISH}
			locale="en-US"
		/>,
	);
	return screen.getByRole("table");
}

const bodyRows = () => within(screen.getByRole("table")).getAllByRole("row").slice(1);

/** One part of a cell, by the row and the column it is in: null when the cell has none. */
function part(row: number, at: number, selector: string): HTMLElement | null {
	const cells = bodyRows()[row]?.children ?? [];
	return cells[at]?.querySelector<HTMLElement>(selector) ?? null;
}

/** What a cell reads, whole. */
const textAt = (row: number, at: number) => bodyRows()[row]?.children[at]?.textContent;

/** What an element says of itself to the theme, and the lengths it is drawn at. */
function drawnAs(element: HTMLElement | null) {
	const style = element?.style;
	return {
		form: element?.dataset["form"],
		total: element?.dataset["total"],
		fill: style?.getPropertyValue("--dd-fill"),
		part: style?.getPropertyValue("--dd-part"),
		against: style?.getPropertyValue("--dd-against"),
	};
}

/** The x of each column a small chart draws. */
const columnsOf = (trend: HTMLElement | null) =>
	[...(trend?.querySelectorAll("rect") ?? [])].map((rect) => rect.getAttribute("x"));

describe("a table over time and the whole", () => {
	it("has a row for each group over the whole range and none for a bucket, in the columns without the time column", () => {
		table({});
		expect(screen.getAllByRole("columnheader").map((th) => th.textContent)).toEqual([
			"Offer",
			"Shown",
			"Accepted",
			"Acceptance rate",
		]);
		expect(bodyRows().map((row) => row.firstElementChild?.textContent)).toEqual([
			"Discount",
			"Pause",
			"Total",
		]);
		expect(textAt(0, 1)).toBe("200");
	});

	it("draws a count's buckets as columns before its number, keeping the place of a bucket with no row", () => {
		table({ trend: ["m1"] });
		const trend = part(1, 1, ".dd-table-trend");
		expect(trend?.dataset).toMatchObject({ form: "columns" });
		expect(trend?.getAttribute("viewBox")).toBe("0 0 3 1");
		// Pause has no row in the second week.
		expect(columnsOf(trend)).toEqual(["0.14", "2.14"]);
		expect(trend?.getAttribute("aria-hidden")).toBe("true");
		// The total is drawn plain.
		expect(part(2, 1, ".dd-table-trend")).toBeNull();
	});

	it("draws a rate's buckets as a line, broken where a bucket has no value", () => {
		table({ trend: ["m3"] });
		const line = part(1, 3, ".dd-table-trend");
		expect(line?.dataset).toMatchObject({ form: "line" });
		expect(line?.querySelectorAll("polyline")).toHaveLength(2);
	});

	it("draws no chart for a table with no whole: its rows are the answer's own", () => {
		const { whole: _whole, compare: _compare, ...plain } = answer;
		table({ trend: ["m1"], change: ["m3"] }, plain);
		expect(bodyRows()).toHaveLength(5);
		expect(document.querySelector(".dd-table-trend, .dd-table-moved")).toBeNull();
	});
});

describe("a part drawn inside its whole", () => {
	it("is in the whole's column, whichever is named first: the bar as long as the whole beside the largest, the part its share of it", () => {
		table({ parts: ["m2", "m1"] });
		expect(drawnAs(part(1, 1, ".dd-table-bar"))).toMatchObject({
			form: "parts",
			fill: "50%",
			part: "0.1",
		});
		expect(part(1, 2, ".dd-table-bar")).toBeNull();
		expect(part(2, 1, ".dd-table-bar")).toBeNull();
		// The two colours are keyed in the headers of the two columns.
		expect(screen.getAllByRole("columnheader").map((th) => th.dataset["key"])).toEqual([
			undefined,
			"whole",
			"part",
			undefined,
		]);
	});

	it.each([
		["two values of which each has more on some row", ["m1", "m2"]],
		["one value", ["m1"]],
		["three values", ["m1", "m2", "m3"]],
	])("is not drawn for %s", (_, parts) => {
		const crossed = { ...answer, whole: { rows: [...whole, ["Odd", 5, 9, 0.5]] } };
		table({ parts }, crossed);
		expect(document.querySelector(".dd-table-bar, th[data-key]")).toBeNull();
	});
});

describe("a dot against the total", () => {
	it("stands where the row does on a round scale, with a tick where the total does; the total is the tick alone", () => {
		table({ dots: ["m3"] });
		// Rates of 29% at most are read on a scale to 50%.
		expect(drawnAs(part(0, 3, ".dd-table-bar"))).toMatchObject({
			form: "dot",
			against: "45.3%",
			fill: "57.6%",
		});
		expect(drawnAs(part(2, 3, ".dd-table-bar"))).toMatchObject({ total: "true", fill: "45.3%" });
	});
});

describe("how a value moved against the period before", () => {
	it("is written after the value, with the rate to a tenth: which way, how far, and the whole of it in words", () => {
		table({ change: ["m3"] });
		expect(textAt(0, 3)).toContain("28.8%");
		expect(part(0, 3, ".dd-table-moved [aria-hidden]")?.textContent).toBe("↓ 1.2 pts");
		expect(part(0, 3, ".dd-table-moved")?.dataset).toMatchObject({ better: "false", way: "down" });
		expect(part(0, 3, ".dd-table-moved .dd-sr-only")?.textContent).toBe(
			"Acceptance rate down 1.2 pts (worse) from 30%",
		);
	});

	it("keeps the room of a row that did not move, and writes the total's as its rows'", () => {
		table({ change: ["m3"] });
		expect(part(1, 3, ".dd-table-moved")?.textContent).toBe("");
		expect(textAt(2, 3)).toContain("22.7%");
		expect(part(2, 3, ".dd-table-moved [aria-hidden]")?.textContent).toBe("↓ 0.7 pts");
	});

	it("is not written for a table that compares with no period", () => {
		const { compare: _compare, ...alone } = answer;
		table({ change: ["m3"] }, alone);
		expect(document.querySelector(".dd-table-moved")).toBeNull();
	});
});
