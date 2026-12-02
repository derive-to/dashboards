import type { Cell } from "@derive-to/dashboards-core";
import { formatCell, writerIn } from "../format";
import type { CellFormat } from "../messages";

/** A count cell as a number: an exact one from its digits. */
export const countOf = (cell: Cell | undefined) =>
	typeof cell === "object" && cell !== null ? Number(cell.v) : Number(cell);

/** The count reported by the source, in the viewer's locale. */
export function countText(cell: Cell, format: CellFormat): string {
	return formatCell(cell, { type: "int" }, format);
}

/** Tabs abbreviate the same count the list gives in full. */
export function tabCount(cell: Cell, format: CellFormat): string {
	const count = countOf(cell);
	if (count <= 9999 || !Number.isFinite(count)) return countText(cell, format);
	return writerIn(format.locale).styled({ notation: "compact", maximumFractionDigits: 1 }, count);
}

/**
 * A noun as a heading, in the reader's language: "task" reads "Task". The one place a noun is
 * capitalised: the records' column and the rows' tab say it alike.
 */
export const headOf = (noun: string | undefined, locale: string | undefined) =>
	noun === undefined ? undefined : `${noun.charAt(0).toLocaleUpperCase(locale)}${noun.slice(1)}`;
