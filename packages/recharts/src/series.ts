import {
	isMark,
	type ResultCell,
	type ResultColumn,
	type ResultRows,
	type TileAnswer,
} from "@derive-dashboards/core";
import { type CellFormat, formatCell, plotValue } from "@derive-dashboards/react";

/** One point of a chart: its x label and a number per series key. */
export type Point = { x: string } & Record<string, number | string | null>;
export type Series = { key: string; label: string; column: ResultColumn };

const isValue = (c: ResultColumn) => c.as.startsWith("m") || c.as.startsWith("c");

const isAll = (cell: ResultCell) => isMark(cell) && cell.mark === "all";

/**
 * Chart data from an answer. The first non-value column is the x axis (the time bucket when
 * there is one). With a second key column, the first value is split into one series per
 * value of it, and Other in that column is one more series; otherwise every value column is
 * its own series. Other on the x axis is one more point; totals are not drawn.
 */
export function toSeries(
	answer: Pick<TileAnswer, "columns" | "rows">,
	format: CellFormat = {},
): { points: Point[]; series: Series[] } {
	const keyCount = answer.columns.filter((c) => !isValue(c)).length;
	const values = answer.columns.slice(keyCount);
	const rows = answer.rows.filter((row) => !row.some((cell) => isAll(cell)));
	const xOf = (row: ResultRows[number]) => formatCell(row[0] ?? null, answer.columns[0], format);
	if (keyCount < 2) {
		const series = values.map((column) => ({ key: column.as, label: column.label, column }));
		const points = rows.map((row) => ({
			x: keyCount === 0 ? "" : xOf(row),
			...Object.fromEntries(values.map((c, i) => [c.as, plotValue(row[keyCount + i] ?? null)])),
		}));
		return { points, series };
	}
	const first = values[0];
	if (first === undefined) return { points: [], series: [] };
	const byX = new Map<string, Point>();
	const names = new Map<string, string>();
	for (const row of rows) {
		const split = row[1] ?? null;
		const key = isMark(split) ? split.mark : `s${JSON.stringify(split)}`;
		names.set(key, formatCell(split, answer.columns[1], format));
		const point = byX.get(xOf(row)) ?? { x: xOf(row) };
		point[key] = plotValue(row[keyCount] ?? null);
		byX.set(xOf(row), point);
	}
	const series = [...names].map(([key, label]) => ({ key, label, column: first }));
	return { points: [...byX.values()], series };
}
