import { isMark, type ResultColumn } from "@derive-to/dashboards-core";
import { TABLE_WORDS } from "../drill/words";
import { formatCell } from "../format";
import { formatPeriod } from "../format-time";
import type { TileRendererProps } from "./props";
import type { Measured } from "./table-cells";
import { isSummary, isTotal } from "./table-scale";

type Read = { tile: TileRendererProps; measured: ReadonlyMap<string, Measured> };

function dotNote({ tile, measured }: Read, column: ResultColumn, at: number) {
	const measure = measured.get(column.id);
	if (!measure?.dot || !measure.bar || measure.scale <= 0) return [];
	const total =
		measure.dot.against === undefined
			? undefined
			: tile.answer.rows.find((row) => isTotal(row))?.[at];
	const tick = total === undefined ? undefined : formatCell(total, column, tile);
	const end = formatCell(measure.scale, column, tile);
	return (tile.messages.tableDotScale ?? TABLE_WORDS.tableDotScale)(column.label, end, tick);
}

function limitedNote(tile: TileRendererProps) {
	const { rows } = tile.answer;
	const hasOther = rows.some((row) => row.some((c) => isMark(c) && c.mark === "other"));
	if ((!hasOther && tile.answer.status !== "truncated") || !rows.some((row) => isTotal(row)))
		return [];
	return (tile.messages.tableLimitedGroups ?? TABLE_WORDS.tableLimitedGroups)(
		rows.filter((r) => !isSummary(r)).length,
	);
}

/** Explain the marks under the table, using the same scale and total as the renderer. */
export function TableNotes(read: Read) {
	const { tile, measured } = read;
	const { columns, compare, receipt } = tile.answer;
	const notes = columns.flatMap((column, at) => dotNote(read, column, at));
	if (compare?.range && [...measured.values()].some((m) => m.moved !== undefined)) {
		const dates = formatPeriod(compare.range, tile, receipt.calendar.timezone);
		notes.unshift((tile.messages.tableComparePeriod ?? TABLE_WORDS.tableComparePeriod)(dates));
	}
	const text = notes.concat(limitedNote(tile)).join(" · ");
	return text ? <p className="dd-tile-note">{text}</p> : null;
}
