import type { ResultCell, ResultColumn } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { csvOf, exportRows } from "../src/export/csv";
import { ENGLISH } from "../src/index";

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

	it("writes a dimension shown as another by what it shows: a sheet's name, never its id", () => {
		const sheet: ResultColumn = { ...reason, label: "Sheet", labels: { l1: "Outdoor brands" } };
		const answer = {
			columns: [sheet, sessions],
			rows: [
				["l1", 3],
				["l9", 1],
			],
		};
		expect(exportRows(answer, ENGLISH).slice(1)).toEqual([
			["Outdoor brands", "3"],
			["l9", "1"],
		]);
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

	it("writes an hour in the clock it was counted in, a repeated one told apart", () => {
		const hour = { id: "time", role: "time", label: "Hour", grain: "hour" } as const;
		const answer = {
			columns: [{ ...reason, ...hour }],
			rows: [["2026-11-01T06:00:00.000000Z"], ["2026-11-01T07:00:00.000000Z"]],
			receipt: { calendar: { timezone: "America/Chicago" } },
		};
		expect(exportRows(answer, ENGLISH).slice(1)).toEqual([
			["2026-11-01T01:00-05:00"],
			["2026-11-01T01:00-06:00"],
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
		const elapsed = { ...wait, unit: "microsecond" };
		expect(exportRows({ columns: [elapsed], rows: [[2_500_000]] }, ENGLISH)).toEqual([
			["Wait (microseconds)"],
			["2500000"],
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

	it("moves the point of a fraction too small or too large to be written without an exponent, as text", () => {
		const rows: ResultCell[][] = [
			[0, 1e-7],
			[0, 1.5e-7],
			[0, -2.5e-9],
			[0, 1e21],
		];
		expect(exportRows({ columns: [rate, share], rows }, ENGLISH).slice(1)).toEqual([
			["0%", "0.00001%"],
			["0%", "0.000015%"],
			["0%", "-0.00000025%"],
			["0%", "100000000000000000000000%"],
		]);
	});

	it("writes a float out in full where JavaScript would write an exponent", () => {
		const rows: ResultCell[][] = [["tiny", 1e-7, null, 1e21]];
		expect(exportRows({ columns: [reason, sessions, revenue, wait], rows }, ENGLISH)[1]).toEqual([
			"tiny",
			"0.0000001",
			"",
			"1000000000000000000000",
		]);
	});

	it("writes a cell that is no finite number as the text it is, guarded, and never as a number", () => {
		const rows: ResultCell[][] = [
			["not a number", Number.NaN, { t: "decimal", v: "=1+1" }, Number.NEGATIVE_INFINITY],
			["with an exponent", { t: "decimal", v: "1e-5" }, { t: "decimal", v: "2.5E3" }, 0],
		];
		expect(exportRows({ columns: [reason, share, revenue, rate], rows }, ENGLISH).slice(1)).toEqual(
			[
				["not a number", "NaN", "'=1+1", "'-Infinity"],
				["with an exponent", "0.001%", "2500", "0%"],
			],
		);
	});

	it("writes a number a driver handed over as text as the number it is in a column of numbers, every digit, and as text anywhere else", () => {
		const rows: ResultCell[][] = [
			["-12", "-12", "9007199254740993.25", "0.425"],
			["=1+1", "=1+1", " 7 ", "n/a"],
		];
		expect(
			exportRows({ columns: [reason, sessions, revenue, share], rows }, ENGLISH).slice(1),
		).toEqual([
			["'-12", "-12", "9007199254740993.25", "42.5%"],
			["'=1+1", "'=1+1", "7", "n/a"],
		]);
	});

	it("guards the words a host gives Other and a total, as it guards any text", () => {
		const rows: ResultCell[][] = [
			[{ mark: "other" }, 4],
			[{ mark: "all" }, 7],
		];
		const words = { other: "=1+1", total: "+2+2" };
		expect(exportRows({ columns: [reason, sessions], rows }, words).slice(1)).toEqual([
			["'=1+1", "4"],
			["'+2+2", "7"],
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

describe("an answer over time with its whole, as CSV", () => {
	const week: ResultColumn = {
		id: "t",
		role: "time",
		label: "Week",
		type: "time",
		member: "task.createdAt",
		grain: "week",
	};
	const rows: ResultCell[][] = [
		["2026-10-26", "Pro", { t: "int", v: "3" }],
		["2026-11-02", "Pro", { t: "int", v: "2" }],
	];

	it("writes the rows by bucket, then the whole's rows under the word a total is written with", () => {
		const whole = { rows: [["Pro", { t: "int", v: "4" }]] as ResultCell[][] };
		expect(exportRows({ columns: [week, reason, sessions], rows, whole }, ENGLISH)).toEqual([
			["Week", "Reason", "Sessions"],
			["2026-10-26", "Pro", "3"],
			["2026-11-02", "Pro", "2"],
			["Total", "Pro", "4"],
		]);
	});

	it("reads each of the whole's cells by its column, which has no time column, and guards the word", () => {
		const whole = {
			rows: [
				["Pro", { t: "int", v: "4" }],
				[{ mark: "all" }, { t: "int", v: "9" }],
			] as ResultCell[][],
		};
		const words = { other: "Other", total: "=Sum" };
		expect(
			exportRows({ columns: [reason, week, sessions], rows: [], whole }, words).slice(1),
		).toEqual([
			["Pro", "'=Sum", "4"],
			["'=Sum", "'=Sum", "9"],
		]);
	});

	it("writes exactly the rows by bucket when there is no whole", () => {
		expect(exportRows({ columns: [week, reason, sessions], rows }, ENGLISH)).toEqual([
			["Week", "Reason", "Sessions"],
			["2026-10-26", "Pro", "3"],
			["2026-11-02", "Pro", "2"],
		]);
	});
});
