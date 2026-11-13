import {
	isMark,
	type ResultCell,
	type ResultColumn,
	type ResultRows,
	type TileAnswer,
} from "@derive-to/dashboards-core";
import { type CellFormat, ENGLISH, formatCell, plotValue } from "@derive-to/dashboards-react";

/** One point of a chart: its x label and a number per series key. */
export type Point = { x: string } & Record<string, number | string | null>;
export type Series = { key: string; label: string; column: ResultColumn };

const isValue = (c: ResultColumn) => c.id.startsWith("m") || c.id.startsWith("c");

/** The series key a dimension's Other draws as. */
export const OTHER_KEY = "other";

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
): { points: Point[]; series: Series[]; split: boolean } {
	const keyCount = answer.columns.filter((c) => !isValue(c)).length;
	// A calc (a share, a change) is what the person added the widget to see, so a chart draws
	// its calcs when it has any; the measures they read stay in the table and the tooltip. The
	// two never share an axis, since they read on different scales.
	const all = answer.columns.slice(keyCount);
	const calcs = all.filter((c) => c.id.startsWith("c"));
	const values = calcs.length > 0 ? calcs : all;
	const rows = answer.rows.filter((row) => !row.some((cell) => isAll(cell)));
	// A key with no value is a group of its own, named as tables name it ("None").
	const keyText = (cell: ResultCell, column: ResultColumn | undefined) =>
		cell === null || cell === ""
			? (format.messages ?? ENGLISH).empty
			: formatCell(cell, column, format);
	const xOf = (row: ResultRows[number]) => keyText(row[0] ?? null, answer.columns[0]);
	if (keyCount < 2) {
		const series = values.map((column) => ({ key: column.id, label: column.label, column }));
		const points = rows.map((row) => ({
			x: keyCount === 0 ? "" : xOf(row),
			...Object.fromEntries(
				values.map((c) => [c.id, plotValue(row[answer.columns.indexOf(c)] ?? null)]),
			),
		}));
		return { points, series, split: false };
	}
	const first = values[0];
	if (first === undefined) return { points: [], series: [], split: true };
	const byX = new Map<string, Point>();
	const names = new Map<string, string>();
	for (const row of rows) {
		const split = row[1] ?? null;
		const key = isMark(split) ? split.mark : `s${JSON.stringify(split)}`;
		names.set(key, keyText(split, answer.columns[1]));
		const point = byX.get(xOf(row)) ?? { x: xOf(row) };
		point[key] = plotValue(row[keyCount] ?? null);
		byX.set(xOf(row), point);
	}
	// Other is the last segment, whatever order the rows came in.
	const series = [...names]
		.map(([key, label]) => ({ key, label, column: first }))
		.toSorted((a, b) => Number(a.key === OTHER_KEY) - Number(b.key === OTHER_KEY));
	return { points: [...byX.values()], series, split: true };
}
