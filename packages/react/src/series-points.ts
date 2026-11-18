import type { ResultCell, TileAnswer } from "@derive-to/dashboards-core";
import { formatCell } from "./format";
import type { CellFormat } from "./messages";
import type { Drawn, Point, Series } from "./series";

// From a chart's point back to the answer: the row behind it, its own cell, and that cell as
// its column writes it. What a chart kit of any make needs to drill from a mark and to show an
// exact value in a tooltip.

/**
 * The answer's row behind a point (or its place) of a series, for `drill.open(row,
 * series.column.id)`; undefined for a point no row stands behind.
 */
export const rowAt = (drawn: Drawn, point: number | Point, seriesKey: string): number | undefined =>
	drawn.rowAt(point, seriesKey);

/** The answer's own cell behind a point of a series; none when no row stands behind it. */
export function pointCell(
	answer: Pick<TileAnswer, "columns" | "rows">,
	drawn: Drawn,
	at: { point: number | Point; series: Series },
): ResultCell | undefined {
	const row = drawn.rowAt(at.point, at.series.key);
	const column = answer.columns.indexOf(at.series.column);
	return row === undefined ? undefined : answer.rows[row]?.[column];
}

/** The answer's own cell behind a point of a series, as its column writes it; none with no row. */
export function pointText(
	answer: Pick<TileAnswer, "columns" | "rows">,
	drawn: Drawn,
	at: { point: number | Point; series: Series },
	format: CellFormat = {},
): string | undefined {
	const cell = pointCell(answer, drawn, at);
	return cell === undefined ? undefined : formatCell(cell, at.series.column, format);
}
