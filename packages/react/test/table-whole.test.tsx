import type { ResultCell, ResultColumn } from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ENGLISH } from "../src/messages";
import { TableTile } from "../src/renderers/index";

afterEach(cleanup);

// A column of large amounts is written in whole units, as a headline is: the cents of
// $821,015.54 are noise beside $326,403.17, and a total of $1,491,463.97 under a headline of
// $1,491,464 reads as two numbers. A column is whole only when every amount in it is large, so
// no small amount loses its cents and a column is never rounded in part; the amount in full is a
// pointer away.

const usd = (v: string): ResultCell => ({ t: "decimal", v });

function must<T>(value: T | undefined): T {
	if (value === undefined) throw new Error("missing");
	return value;
}

const columns: ResultColumn[] = [
	{ id: "d1", role: "dimension", label: "Save type", type: "string" },
	{ id: "m1", role: "measure", label: "Revenue", type: "decimal", unit: "USD" },
	{ id: "m2", role: "measure", label: "Per customer", type: "decimal", unit: "USD" },
	{ id: "m3", role: "measure", label: "Rate", type: "float", format: "percent" },
	{ id: "m4", role: "measure", label: "Score", type: "decimal" },
];

const first: ResultCell[] = ["Discount", usd("821015.54"), usd("306.92"), 83.4, usd("16685.25")];

const rows: ResultCell[][] = [
	first,
	["Pause", usd("183842.23"), usd("1255.34"), 53.2, usd("2400.5")],
	["Redirect", usd("0"), usd("628.77"), 75, usd("1000")],
	[{ mark: "all" }, usd("1004857.77"), usd("297.94"), 69.1, usd("20085.75")],
];

type Given = {
	rows?: ResultCell[][];
	display?: Record<string, unknown>;
	columns?: ResultColumn[];
};

const tile = (given: Given = {}) => (
	<TableTile
		answer={{ columns: given.columns ?? columns, rows: given.rows ?? rows } as never}
		widget={{ kind: "table", queries: {}, display: given.display ?? {} } as never}
		messages={ENGLISH}
		locale="en-US"
	/>
);

const draw = (given: Given = {}) => render(tile(given));

/** A column's cells, top to bottom. */
const cellsOf = (at: number) => [
	...screen.getByRole("table").querySelectorAll(`tbody tr > :nth-child(${String(at + 1)})`),
];

/** A column's cells as read, top to bottom, and each one's title once the pointer is over it. */
const column = (at: number) =>
	cellsOf(at).map((cell) => {
		fireEvent.pointerMove(cell);
		return [cell.textContent, cell.getAttribute("title")];
	});

describe("a table's column of amounts", () => {
	it("is written in whole units when every amount in it is a thousand or more, nothing or none", () => {
		draw();
		expect(column(1)).toEqual([
			["$821,016", "$821,015.54"],
			["$183,842", "$183,842.23"],
			["$0", null],
			["$1,004,858", "$1,004,857.77"],
		]);
	});

	it("keeps the places a person set, however large every amount is", () => {
		const [own, revenue, ...rest] = columns;
		draw({ columns: [must(own), { ...must(revenue), places: 2 }, ...rest] });
		expect(column(1).map(([text]) => text)).toEqual([
			"$821,015.54",
			"$183,842.23",
			"$0",
			"$1,004,857.77",
		]);
	});

	it("keeps its cents when any amount in it is small, so none loses its own and none is rounded beside one that is not", () => {
		draw();
		expect(column(2).map(([text]) => text)).toEqual(["$306.92", "$1,255.34", "$628.77", "$297.94"]);
		expect(column(2).map(([, title]) => title)).toEqual([null, null, null, null]);
	});

	it("leaves a percent as it is, and writes a column of large plain numbers whole too", () => {
		draw();
		expect(column(3).map(([text]) => text)).toEqual(["83.4%", "53.2%", "75%", "69.1%"]);
		expect(column(4)).toEqual([
			["16,685", "16,685.25"],
			["2,401", "2,400.5"],
			["1,000", null],
			["20,086", "20,085.75"],
		]);
	});

	it("is written in full where the widget asks", () => {
		draw({ display: { full: true } });
		expect(column(1).map(([text]) => text)).toEqual([
			"$821,015.54",
			"$183,842.23",
			"$0",
			"$1,004,857.77",
		]);
	});

	it("writes a bar's number the same way", () => {
		draw({ display: { bars: ["m1"] } });
		expect(
			[...screen.getByRole("table").querySelectorAll(".dd-table-bar-value")].map(
				(value) => value.textContent,
			),
		).toEqual(["$821,016", "$183,842", "$0"]);
	});

	it("writes an amount in full only as the pointer comes over its cell, not for every cell drawn", () => {
		draw();
		expect(cellsOf(1).map((cell) => cell.getAttribute("title"))).toEqual([null, null, null, null]);
		fireEvent.pointerMove(cellsOf(1)[1] as Element);
		expect(cellsOf(1).map((cell) => cell.getAttribute("title"))).toEqual([
			null,
			"$183,842.23",
			null,
			null,
		]);
	});

	it("says in full the amount the cell holds now, after a new answer under the pointer", () => {
		const drawn = draw();
		expect(column(1)[0]).toEqual(["$821,016", "$821,015.54"]);
		drawn.rerender(
			tile({ rows: [["Discount", usd("5000"), ...first.slice(2)], ...rows.slice(1)] }),
		);
		expect(cellsOf(1)[0]?.textContent).toBe("$5,000");
		expect(column(1)[0]).toEqual(["$5,000", null]);
	});

	it("keeps its cents beside an amount too small for a float to hold, which is not nothing", () => {
		const tiny = usd(`0.${"0".repeat(399)}1`);
		draw({ rows: [first, ["Pause", tiny, usd("1"), 1, usd("1")]] });
		expect(cellsOf(1)[0]?.textContent).toBe("$821,015.54");
	});

	it("is not whole for a column with no large amount at all", () => {
		draw({ rows: [["Discount", usd("0"), usd("0"), 0, usd("0")]] });
		expect(column(1)).toEqual([["$0", null]]);
	});
});
