import type { ResultCell, ResultColumn } from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { csvOf, exportRows } from "../src/export/csv";
import { fileName } from "../src/export/download";
import { DashboardsProvider, ENGLISH } from "../src/index";
import { Tile } from "../src/Tile";
import { fakeClient, receipt } from "./fake";

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

// A tile's answer as a CSV file: what a spreadsheet reads back is what was exported, whatever
// the texts hold; numbers are their own digits; and no text runs as a formula.

const reason: ResultColumn = { id: "d1", role: "dimension", label: "Reason", type: "string" };
const sessions: ResultColumn = { id: "m1", role: "measure", label: "Sessions", type: "int" };
const revenue: ResultColumn = {
	id: "m2",
	role: "measure",
	label: "Revenue",
	type: "decimal",
	unit: "USD",
};
const rate: ResultColumn = {
	id: "c1",
	role: "calc",
	label: "Save rate",
	type: "decimal",
	format: "percent",
};
const share: ResultColumn = { ...rate, id: "c2", label: "Share", fraction: true };
const wait: ResultColumn = {
	id: "m3",
	role: "measure",
	label: "Wait",
	type: "decimal",
	format: "duration",
};
const dec = (v: string): ResultCell => ({ t: "decimal", v });

/** One step of reading CSV back: the text so far, by RFC 4180. */
type Reading = { rows: string[][]; row: string[]; field: string; quoted: boolean; skip: boolean };

/** A character inside quotes: a doubled quote is one quote, a lone one ends the quotes. */
function inQuotes(state: Reading, char: string, next: string | undefined): Reading {
	if (char !== '"') return { ...state, field: state.field + char };
	return next === '"'
		? { ...state, field: `${state.field}"`, skip: true }
		: { ...state, quoted: false };
}

/** A character outside quotes: a comma ends a field, a line break a row. */
function outside(state: Reading, char: string, next: string | undefined): Reading {
	if (char === '"') return { ...state, quoted: true };
	if (char === ",") return { ...state, row: [...state.row, state.field], field: "" };
	if (char !== "\r" || next !== "\n") return { ...state, field: state.field + char };
	return {
		...state,
		rows: [...state.rows, [...state.row, state.field]],
		row: [],
		field: "",
		skip: true,
	};
}

/** CSV text read back as rows of fields, as a spreadsheet reads it. */
function parse(text: string): string[][] {
	const chars = Array.from(text);
	const start: Reading = { rows: [], row: [], field: "", quoted: false, skip: false };
	return chars.reduce((state, char, i) => {
		if (state.skip) return { ...state, skip: false };
		return state.quoted ? inQuotes(state, char, chars[i + 1]) : outside(state, char, chars[i + 1]);
	}, start).rows;
}

/** Texts a host's data can hold: commas, quotes, line breaks, the starts of a formula, other scripts, nothing. */
const HOSTILE = [
	"plain",
	"a,b",
	'say "hi"',
	"line\nbreak",
	"carriage\r\nreturn",
	"",
	" lead",
	"trail ",
	"=1+1",
	"+1",
	"-1",
	"@x",
	"\tx",
	"ünï",
	"名前",
	'"',
	',"\n',
];

describe("an answer as CSV", () => {
	it("reads back as the rows exported, whatever its texts and labels hold", () => {
		const columns = HOSTILE.map(
			(label, i): ResultColumn => ({ ...reason, id: `d${String(i)}`, label }),
		);
		const answer = {
			columns,
			rows: HOSTILE.map((text) => HOSTILE.map((other) => `${text}${other}`)),
		};
		expect(parse(csvOf(answer, ENGLISH))).toEqual(exportRows(answer, ENGLISH));
	});

	it("leads a text that begins as a formula does with an apostrophe, and leaves a number below zero a number", () => {
		const answer = {
			columns: [reason, sessions],
			rows: [
				["=SUM(A1)", -5],
				["+1", 2],
				["@x", 3],
				["-x", 4],
			],
		};
		expect(exportRows(answer, ENGLISH).slice(1)).toEqual([
			["'=SUM(A1)", "-5"],
			["'+1", "2"],
			["'@x", "3"],
			["'-x", "4"],
		]);
	});

	it("writes a number as its own digits, every one, and puts what formatting would have said in the heading", () => {
		const columns = [reason, sessions, revenue, wait];
		const rows: ResultCell[][] = [
			["Pro", { t: "int", v: "1842" }, dec("9007199254740993.25"), 0.1],
		];
		expect(exportRows({ columns, rows }, ENGLISH)).toEqual([
			["Reason", "Sessions", "Revenue (USD)", "Wait (seconds)"],
			["Pro", "1842", "9007199254740993.25", "0.1"],
		]);
	});

	it("writes a percent in percent points with its sign, moving the point of one held as a fraction", () => {
		const columns = [rate, share];
		const rows: ResultCell[][] = [
			[42.5, 0.425],
			[dec("55.620000"), dec("0.4250")],
			[dec("-7"), dec("-0.07")],
			[dec("0"), dec("0.005")],
			[dec("100"), dec("1")],
		];
		expect(exportRows({ columns, rows }, ENGLISH).slice(1)).toEqual([
			["42.5%", "42.5%"],
			["55.620000%", "42.50%"],
			["-7%", "-7%"],
			["0%", "0.5%"],
			["100%", "100%"],
		]);
	});

	it("writes nothing for no value, the fold's word for Other and a total, and true or false", () => {
		const flag: ResultColumn = { ...reason, id: "d2", label: "Annual", type: "boolean" };
		const rows: ResultCell[][] = [
			["Pro", true, null],
			[null, false, 3],
			[{ mark: "other" }, { mark: "other" }, 4],
			[{ mark: "all" }, { mark: "all" }, 7],
		];
		expect(exportRows({ columns: [reason, flag, sessions], rows }, ENGLISH).slice(1)).toEqual([
			["Pro", "true", ""],
			["", "false", "3"],
			["Other", "Other", "4"],
			["Total", "Total", "7"],
		]);
	});
});

describe("the file a tile's answer is saved as", () => {
	it.each([
		["Revenue / plan: Q3?", "Revenue plan Q3.csv"],
		["  Sessions,   by week  ", "Sessions by week.csv"],
		["Umsatz für März", "Umsatz für März.csv"],
		["///", "data.csv"],
	])("is named by its title, without what a file system refuses: %s", (title, name) => {
		expect(fileName(title, "csv")).toBe(name);
	});
});

/** A tile of one answer, in a provider that offers CSV or not. */
function tile(csv?: boolean) {
	const answer = { columns: [reason, sessions], rows: [["Pro", 3]] };
	return render(
		<DashboardsProvider client={fakeClient([])} {...(csv === undefined ? {} : { csv })}>
			<Tile
				widgetId="w"
				widget={{ kind: "table", title: "By reason", queries: {} }}
				loading={false}
				result={{ widgetId: "w", ...answer, status: "complete", receipt }}
			/>
		</DashboardsProvider>,
	);
}

describe("a tile's CSV button", () => {
	it("saves the tile's answer as a file named by its title", () => {
		const saved: { name: string; parts: BlobPart[] }[] = [];
		vi.spyOn(URL, "createObjectURL").mockImplementation(() => "blob:tile");
		vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {
			// Nothing to free: the address was never made.
		});
		vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function click(
			this: HTMLAnchorElement,
		) {
			saved.push({ name: this.download, parts: [this.href] });
		});
		tile();
		fireEvent.click(screen.getByRole("button", { name: "Download By reason as CSV" }));
		expect(saved).toEqual([{ name: "By reason.csv", parts: ["blob:tile"] }]);
	});

	it("is not drawn where the provider turns it off", () => {
		tile(false);
		expect(screen.queryByRole("button", { name: "Download By reason as CSV" })).toBeNull();
	});
});
