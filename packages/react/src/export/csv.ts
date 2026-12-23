import {
	cellDigits,
	isMark,
	movePoint,
	type ResultCell,
	type ResultColumn,
	roleOf,
	type TileAnswer,
	wholeAnswer,
} from "@derive-to/dashboards-core";
import { isNumeric } from "../columns";
import { zonedText } from "../format-time";
import type { Messages } from "../messages";

// A tile's answer as CSV: what the tile shows, as data a spreadsheet reads. Numbers are written
// as their own digits, never as the tile formats them, so an exact amount keeps every digit
// and a spreadsheet reads a number, not words. What formatting would have said is put in the
// heading instead (the currency, seconds). Fields are quoted as RFC 4180 asks, and a text that
// begins as a formula does is led by an apostrophe, so no cell of a host's data runs as one.

type Answer = Pick<TileAnswer, "columns" | "rows"> & {
	whole?: TileAnswer["whole"];
	receipt?: { calendar: { timezone: string } };
};
type Words = Pick<Messages, "other" | "total">;

/** The clock an answer's hours were counted in. */
const zoneOf = (answer: Answer) => answer.receipt?.calendar.timezone ?? "UTC";

/** A text a spreadsheet must not take for a formula: one that begins as a formula does is led by an apostrophe. */
const guarded = (text: string) => (/^[=+\-@\t\r]/u.test(text) ? `'${text}` : text);

/** A field as CSV writes it: in quotes, its own quotes doubled, when it holds a comma, a quote or a line break. */
const field = (text: string) => (/[",\r\n]/u.test(text) ? `"${text.replaceAll('"', '""')}"` : text);

/** A column's heading: its label, with the unit its numbers are in when the digits alone would lose it. */
function headingOf(column: ResultColumn): string {
	// A duration counts seconds, or the microseconds of an elapsed: its unit says which.
	if (column.format === "duration") return guarded(`${column.label} (${column.unit ?? "second"}s)`);
	if (column.format === "percent" || column.unit === undefined) return guarded(column.label);
	return guarded(`${column.label} (${column.unit})`);
}

/**
 * A number's digits as a spreadsheet reads them: as they are, and a percent in percent points
 * with its sign (42.5%). A percent held as a fraction has its point moved two places as text;
 * no value is put through a float on the way.
 */
const written = (digits: string, column: ResultColumn) =>
	column.format === "percent"
		? `${column.fraction === true ? movePoint(digits, 2) : digits}%`
		: digits;

/**
 * What is written in place of a cell's own text: a dimension shown as another (an id shown as its
 * name), or a minute or an hour in the clock it was counted in, as the tile names it.
 */
function shownAs(cell: ResultCell, column: ResultColumn, zone: string): string | undefined {
	if (typeof cell !== "string") return undefined;
	const clock = column.grain === "minute" || column.grain === "hour";
	return column.labels?.[cell] ?? (clock ? zonedText(cell, zone) : undefined);
}

/**
 * One cell: nothing for no value, the fold's word for a mark, true or false, a number's own
 * digits as a plain decimal, and any other text guarded. A text is a number only in a column
 * of numbers, where a driver may hand one over as text: "-12" there is a number, never a
 * formula. A cell of a number's kind that is no finite number (not a number, or an exact cell
 * whose text is none) is written as the text it is, guarded as any text.
 */
function cellText(cell: ResultCell, column: ResultColumn, words: Words, zone: string): string {
	if (cell === null) return "";
	// A fold's word is the host's own text, so it is guarded as any text is.
	if (isMark(cell)) return guarded(cell.mark === "all" ? words.total : words.other);
	if (typeof cell === "boolean") return String(cell);
	const label = shownAs(cell, column, zone);
	if (label !== undefined) return guarded(label);
	const digits = typeof cell === "string" && !isNumeric(column) ? undefined : cellDigits(cell);
	if (digits !== undefined) return written(digits, column);
	return guarded(typeof cell === "object" ? cell.v : String(cell));
}

/**
 * The whole's rows (`time.whole`) in the answer's columns: each cell read by its column's id,
 * since the whole has no time column, and the time cell holding the word a total row's group
 * holds, so the file adds up as the tile reads. None when the answer has no whole.
 */
function wholeRows(answer: Answer, words: Words): string[][] {
	const whole = wholeAnswer(answer);
	if (whole === undefined) return [];
	const places = answer.columns.map((column) => whole.columns.findIndex((c) => c.id === column.id));
	return whole.rows.map((cells) =>
		answer.columns.map((column, at) =>
			roleOf(column) === "time"
				? guarded(words.total)
				: cellText(cells[places[at] ?? -1] ?? null, column, words, zoneOf(answer)),
		),
	);
}

/**
 * The answer as rows of texts: its headings, then each row, every cell as it is exported, then
 * the whole's rows when it has one. `words` name Other and a total.
 */
export function exportRows(answer: Answer, words: Words): string[][] {
	return [
		answer.columns.map((column) => headingOf(column)),
		...answer.rows.map((cells) =>
			answer.columns.map((column, at) =>
				cellText(cells[at] ?? null, column, words, zoneOf(answer)),
			),
		),
		...wholeRows(answer, words),
	];
}

/** Rows of texts as CSV text: a line per row, each ended as RFC 4180 ends one. */
export const csvLines = (rows: readonly (readonly string[])[]): string =>
	rows.map((row) => `${row.map((text) => field(text)).join(",")}\r\n`).join("");

/** The answer as CSV text. */
export const csvOf = (answer: Answer, words: Words): string => csvLines(exportRows(answer, words));
