import { type HoverStop, pairKey } from "@derive-to/dashboards-charts";
import type { Drawn, Point, Series } from "@derive-to/dashboards-react";
import type { RowAt } from "./answer-check";
import { keyedPoints } from "./point-keys";

// The values a reader of a tile's answer draws, one a row of the answer, in the answer's order:
// each a point (a value of the first field, keyed by its raw cell as a bar by category is) and a
// series (the one value, or a value of the second field), with the row behind it. A stack, a
// flow and a swarm are read from these, so each takes its things in the order the answer gives
// them, and leads from a mark back to the row.

/** A value of the answer: its point, that point's key and place, its series, and its row. */
export type AnswerCell = { point: Point; i: number; key: string; series: Series; row: number };

/** The value at a cell as a chart takes it: a number, or none (one that is not, as a quotient by zero). */
export function numberAt(cell: AnswerCell): number | null {
	const value = cell.point[cell.series.key];
	return typeof value === "number" && Number.isFinite(value) ? value : null;
}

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
 * The way back from a value a host selects to the answer's row, by the keys a chart gives its
 * marks: a stop's own key (a flow's path, a swarm's dot), or a stop's and its item's (a stack's
 * segment, its row and its part).
 */
export function rowsBy(rows: ReadonlyMap<string, number>, by: "stop" | "item"): RowAt {
	const keyOf = (stop: HoverStop, item: { key: string } | undefined) =>
		by === "stop" ? stop.key : item === undefined ? undefined : pairKey(stop.key, item.key);
	return (stop, item) => {
		const key = keyOf(stop, item);
		return key === undefined ? undefined : rows.get(key);
	};
}
