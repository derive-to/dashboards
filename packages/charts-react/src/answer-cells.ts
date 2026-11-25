import type { ValueIn } from "@derive-to/dashboards-charts";
import { cellDigits, type ResultCell, type ResultColumn } from "@derive-to/dashboards-core";
import { type Drawn, type Point, plotValue, type Series } from "@derive-to/dashboards-react";
import type { Answer, RowAt } from "./answer-check";
import { keyedPoints } from "./point-keys";

// The values a reader of a tile's answer draws, one a row of the answer, in the answer's order:
// each a point (a value of the first field, keyed by its raw cell as a bar by category is) and a
// series (the one value, or a value of the second field), with the row behind it. A stack, a
// flow and a swarm are read from these, so each takes its things in the order the answer gives
// them, and leads from a mark back to the row.

/** A value of the answer: its point, that point's key and place, its series, and its row. */
export type AnswerCell = { point: Point; i: number; key: string; series: Series; row: number };

/**
 * A cell of the answer as a chart takes it: a decimal the answer gives as text by its own digits
 * (a chart draws its number and writes, adds and divides its digits, so a total past what a float
 * holds still says what its parts say), any other number as it is, and none for a cell that is
 * no finite number (a quotient by zero, a mark).
 */
export function chartValue(cell: ResultCell | undefined): ValueIn {
	const number = cell === undefined ? null : plotValue(cell);
	if (number === null || !Number.isFinite(number)) return null;
	return typeof cell === "number" ? number : (cellDigits(cell) ?? number);
}

/** The value of an answer's row in a column, as a chart takes it (`chartValue`). */
export const valueAt = (answer: Answer, row: number, column: ResultColumn): ValueIn =>
	chartValue(answer.rows[row]?.[answer.columns.indexOf(column)]);

/** The answer's values of these series, one a row of the answer, in the answer's order. */
export function cellsOf(drawn: Drawn, series: readonly Series[]): AnswerCell[] {
	return keyedPoints(drawn)
		.flatMap(({ point, i, key }) =>
			series.flatMap((one) => {
				const row = drawn.rowAt(i, one.key);
				return row === undefined ? [] : [{ point, i, key, series: one, row }];
			}),
		)
		.toSorted((a, b) => a.row - b.row);
}

/**
 * The way back from a value a host selects to the answer's row, by the key a chart gives its
 * mark: a stop's own (a flow's path, a swarm's dot).
 */
export const rowsBy =
	(rows: ReadonlyMap<string, number>): RowAt =>
	(stop) =>
		rows.get(stop.key);
