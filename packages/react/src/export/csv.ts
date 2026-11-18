import {
	isMark,
	type ResultCell,
	type ResultColumn,
	type TileAnswer,
} from "@derive-to/dashboards-core";
import type { Messages } from "../messages";

// A tile's answer as CSV: what the tile shows, as data a spreadsheet reads. Numbers are written
// as their own digits, never as the tile formats them, so an exact amount keeps every digit
// and a spreadsheet reads a number, not words. What formatting would have said is put in the
// heading instead (the currency, seconds). Fields are quoted as RFC 4180 asks, and a text that
// begins as a formula does is led by an apostrophe, so no cell of a host's data runs as one.

type Answer = Pick<TileAnswer, "columns" | "rows">;
type Words = Pick<Messages, "other" | "total">;

/** A text a spreadsheet must not take for a formula: one that begins as a formula does is led by an apostrophe. */
const guarded = (text: string) => (/^[=+\-@\t\r]/u.test(text) ? `'${text}` : text);

/** A field as CSV writes it: in quotes, its own quotes doubled, when it holds a comma, a quote or a line break. */
const field = (text: string) => (/[",\r\n]/u.test(text) ? `"${text.replaceAll('"', '""')}"` : text);

/** A column's heading: its label, with the unit its numbers are in when the digits alone would lose it. */
function headingOf(column: ResultColumn): string {
	if (column.format === "duration") return guarded(`${column.label} (seconds)`);
	if (column.format === "percent" || column.unit === undefined) return guarded(column.label);
	return guarded(`${column.label} (${column.unit})`);
}

const PLAIN_DECIMAL = /^(?<sign>-?)(?<whole>\d+)(?:\.(?<part>\d+))?$/u;

/** A plain decimal times a hundred, by moving its point: "0.425" is "42.5". A number in another form goes through a float. */
function timesHundred(digits: string): string {
	const found = PLAIN_DECIMAL.exec(digits)?.groups;
	if (found === undefined) return String(Number(digits) * 100);
	const part = (found.part ?? "").padEnd(2, "0");
	const whole = `${found.whole ?? ""}${part.slice(0, 2)}`.replace(/^0+(?=\d)/u, "");
	const rest = part.slice(2);
	return `${found.sign ?? ""}${whole}${rest === "" ? "" : `.${rest}`}`;
}

/** A number as a spreadsheet reads it: its own digits, and a percent in percent points with its sign (42.5%). */
function numberText(cell: number | { v: string }, column: ResultColumn): string {
	const digits = typeof cell === "number" ? String(cell) : cell.v;
	if (column.format !== "percent") return digits;
	return `${column.fraction === true ? timesHundred(digits) : digits}%`;
}

/** One cell: nothing for no value, the fold's word for a mark, true or false, a text guarded, a number's digits. */
function cellText(cell: ResultCell, column: ResultColumn, words: Words): string {
	if (cell === null) return "";
	if (isMark(cell)) return cell.mark === "all" ? words.total : words.other;
	if (typeof cell === "boolean") return String(cell);
	if (typeof cell === "string") return guarded(cell);
	return numberText(cell, column);
}

/** The answer as rows of texts: its headings, then each row, every cell as it is exported. */
export function exportRows(answer: Answer, words: Words): string[][] {
	return [
		answer.columns.map((column) => headingOf(column)),
		...answer.rows.map((cells) =>
			answer.columns.map((column, at) => cellText(cells[at] ?? null, column, words)),
		),
	];
}

/** The answer as CSV text: a line per row, each ended as RFC 4180 ends one. */
export const csvOf = (answer: Answer, words: Words): string =>
	exportRows(answer, words)
		.map((row) => `${row.map((text) => field(text)).join(",")}\r\n`)
		.join("");
