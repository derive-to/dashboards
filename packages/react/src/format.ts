import {
	cellDigits,
	isMark,
	type NumberShape,
	numberWriters,
	type ResultCell,
	type ResultColumn,
	wholePlaces,
} from "@derive-to/dashboards-core";
import { isNumberValue } from "./columns";
import { formatBucket, formatInstant } from "./format-time";
import type { CellFormat, Messages } from "./messages";

// A cell as text for a person. Numbers are written by core's one writer of numbers, as the
// charts write theirs; this picks what kind of cell it is and its words for nothing and marks.

/** The kit's number writer for each locale, made once: a table writes every cell by one. */
export const writerIn = numberWriters();

/**
 * The words a cell is written with: a gap, Other, a total, a group with none, true and false.
 * `formatCell`'s default and part of `ENGLISH`, held apart so a chart tile brings these words,
 * not the whole catalog.
 */
export const ENGLISH_CELL = {
	other: "Other",
	total: "Total",
	empty: "None",
	noValue: "–",
	drillNone: (field: string) => `No ${field.toLowerCase()}`,
	drillYes: "Yes",
	drillNo: "No",
} satisfies Partial<Messages>;

/**
 * A number for drawing. Exact values stay strings everywhere else; a chart needs a number
 * for the pixel position only, never for a label.
 */
export function plotValue(cell: ResultCell): number | null {
	if (cell === null || typeof cell === "boolean" || isMark(cell)) return null;
	if (typeof cell === "number") return cell;
	const value = Number(typeof cell === "string" ? cell : cell.v);
	return Number.isFinite(value) ? value : null;
}

/** What formatting reads of a column: its type, and a time bucket's grain or a money unit. */
export type Shape = Pick<
	ResultColumn,
	| "id"
	| "role"
	| "type"
	| "grain"
	| "unit"
	| "format"
	| "signed"
	| "fraction"
	| "labels"
	| "places"
	| "durationUnit"
> &
	Pick<NumberShape, "beside">;

/** Whether a cell is a total's mark: it stands for every group of its column. */
export const isTotal = (cell: ResultCell | undefined) =>
	cell !== undefined && isMark(cell) && cell.mark === "all";

/** The unformatted key used for group matching, lexical sorting and template links. */
export function rawCellText(cell: ResultCell | undefined): string | undefined {
	if (cell === undefined || cell === null || isMark(cell)) return undefined;
	return typeof cell === "object" ? cell.v : String(cell);
}

/** A dimension label identifies the missing field in tables and drill selections alike. */
export function groupText(
	cell: ResultCell,
	column: ResultColumn | undefined,
	format: CellFormat & { messages: Messages },
) {
	return cell === null
		? format.messages.drillNone(column?.label ?? "")
		: formatCell(cell, column, format);
}

/**
 * A column with the provider's places for a percent (`percentPlaces`), where it is one that asks
 * for none of its own.
 */
const placedColumn = (
	column: Partial<Shape> | undefined,
	format: CellFormat,
): Partial<Shape> | undefined =>
	format.percentPlaces === undefined || column?.format !== "percent" || column.places !== undefined
		? column
		: { ...column, places: format.percentPlaces };

/**
 * A cell as text for a person, in their locale and words. A renderer can pass its own props as
 * `format`: they carry both.
 */
export function formatCell(
	cell: ResultCell,
	column?: Partial<Shape>,
	format: CellFormat = {},
): string {
	const { locale, messages = ENGLISH_CELL } = format;
	if (cell === null) return messages.noValue;
	if (isMark(cell)) return isTotal(cell) ? messages.total : messages.other;
	if (typeof cell === "boolean") return cell ? messages.drillYes : messages.drillNo;
	if (typeof cell !== "string") return writerIn(locale).text(cell, placedColumn(column, format));
	return stringText(cell, column, format);
}

/** A string cell: its label, else a number a driver sent as text, else text, a date or a time. */
function stringText(cell: string, column: Partial<Shape> | undefined, format: CellFormat) {
	const label = column?.labels?.[cell];
	if (label !== undefined) return label;
	const sent = numberSent(cell, column);
	if (sent === undefined) return formatText(cell, column, format.locale, format.timeZone);
	return writerIn(format.locale).text(sent, placedColumn(column, format));
}

/** Decimal text as a driver may write it: a plus before it, a point with no digit before or after it. */
const plain = (text: string) =>
	text
		.trim()
		.replace(/^\+/u, "")
		.replace(/^(-?)\./u, "$10.")
		.replace(/\.$/u, "");

/** A value a driver sent as its text, in a measure or a calc of numbers: its digits, to be written as any number is. */
export function numberSent(
	text: string,
	column: Partial<Shape> | undefined,
): { v: string } | undefined {
	const digits = isNumberValue(column) && /\d/u.test(text) ? cellDigits(plain(text)) : undefined;
	return digits === undefined ? undefined : { v: digits };
}

/** A text cell: a time bucket's label, an instant (in the dashboard's zone when given), or the text itself. */
function formatText(
	text: string,
	column: Partial<Shape> | undefined,
	locale?: string,
	timeZone?: string,
): string {
	if (column?.grain !== undefined) return formatBucket(text, column.grain, locale, { timeZone });
	return column?.type === "time" ? formatInstant(text, locale, timeZone) : text;
}

/**
 * A short axis label: 12K, $1.25M, 0.025. A tick is written in three figures, which hold
 * every round step an axis takes, so no two ticks read alike and none reads off its line.
 */
export function formatTick(value: number, column?: Partial<Shape>, locale?: string): string {
	return writerIn(locale).tick(value, column);
}

export { formatBucket, formatInstant, formatInstantAt } from "./format-time";

/** A share of a whole, as a column says it. */
const SHARE = { format: "percent", fraction: true } as const;

/**
 * A share of a whole as every percent is written, but never as all of it when it is not: one
 * that would round to the whole is cut short instead ("99.99%" for 99.997%), at its own places
 * or a hundredth, whichever is finer.
 */
export function shareText(share: number, format: CellFormat): string {
	const written = formatCell(share, SHARE, format);
	if (!(share < 1) || written !== formatCell(1, SHARE, format)) return written;
	const places = wholePlaces(Math.max(2, format.percentPlaces ?? 2));
	const cut = { style: "percent", maximumFractionDigits: places } as const;
	return writerIn(format.locale).styled({ ...cut, roundingMode: "floor" }, share);
}
