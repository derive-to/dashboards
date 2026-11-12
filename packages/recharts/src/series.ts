import type { ResultColumn, TileAnswer } from "@derive-dashboards/core";
import { formatCell, plotValue } from "@derive-dashboards/react";

/** One point of a chart: its x label and a number per series key. */
export type Point = { x: string } & Record<string, number | string | null>;
export type Series = { key: string; label: string; column: ResultColumn };

const isValue = (c: ResultColumn) => c.as.startsWith("m") || c.as.startsWith("c");

/** The series a segment's left-out values draw as. */
const OTHER = "other";

/**
 * Chart data from an answer. The first non-value column is the x axis (the time bucket when
 * there is one). With a second key column, the first value is split into one series per
 * value of it, and a segment's left-out values (`segmentOther`) are one more, "Other";
 * otherwise every value column is its own series.
 */
export function toSeries(
	answer: Pick<TileAnswer, "columns" | "rows" | "segmentOther">,
	locale?: string,
): { points: Point[]; series: Series[] } {
	const keyCount = answer.columns.filter((c) => !isValue(c)).length;
	const values = answer.columns.slice(keyCount);
	const xOf = (row: TileAnswer["rows"][number]) =>
		formatCell(row[0] ?? null, answer.columns[0], locale);
	if (keyCount < 2) {
		const series = values.map((column) => ({ key: column.as, label: column.label, column }));
		const points = answer.rows.map((row) => ({
			x: keyCount === 0 ? "" : xOf(row),
			...Object.fromEntries(values.map((c, i) => [c.as, plotValue(row[keyCount + i] ?? null)])),
		}));
		return { points, series };
	}
	const first = values[0];
	if (first === undefined) return { points: [], series: [] };
	const byX = new Map<string, Point>();
	const names = new Map<string, string>();
	const add = (row: TileAnswer["rows"][number], key: string, label: string) => {
		names.set(key, label);
		const point = byX.get(xOf(row)) ?? { x: xOf(row) };
		point[key] = plotValue(row[keyCount] ?? null);
		byX.set(xOf(row), point);
	};
	for (const row of answer.rows) {
		const split = row[1] ?? null;
		add(row, `s${JSON.stringify(split)}`, formatCell(split, answer.columns[1], locale));
	}
	for (const row of answer.segmentOther ?? []) add(row, OTHER, "Other");
	const series = [...names].map(([key, label]) => ({ key, label, column: first }));
	return { points: [...byX.values()], series };
}
