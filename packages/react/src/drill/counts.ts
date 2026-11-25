import type { Cell } from "@derive-to/dashboards-core";
import { formatCell } from "../format";
import type { CellFormat } from "../messages";

/** A count cell as a number: an exact one from its digits. */
export const countOf = (cell: Cell | undefined) =>
	typeof cell === "object" && cell !== null ? Number(cell.v) : Number(cell);

const MANY = 10_000;

/**
 * A count as a person reads it, the same in the header, the list's footer and the phone's button:
 * past 10,000 it reads "10,000+", since the exact figure past that point tells nothing more. The
 * exact count stays in the answer.
 */
export function countText(cell: Cell, format: CellFormat): string {
	return countOf(cell) > MANY
		? `${formatCell(MANY, { type: "int" }, format)}+`
		: formatCell(cell, { type: "int" }, format);
}

/**
 * A noun as a heading, in the reader's language: "task" reads "Task". The one place a noun is
 * capitalised: the records' column and the rows' tab say it alike.
 */
export const headOf = (noun: string | undefined, locale: string | undefined) =>
	noun === undefined ? undefined : `${noun.charAt(0).toLocaleUpperCase(locale)}${noun.slice(1)}`;
