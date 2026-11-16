import {
	isMark,
	type ResultCell,
	type ResultColumn,
	type ResultRows,
	type TileAnswer,
} from "@derive-to/dashboards-core";
import { formatCell, plotValue } from "./format";
import { type CellFormat, ENGLISH } from "./messages";

/** One point of a chart: its x label and a number per series key. */
export type Point = { x: string } & Record<string, number | string | null>;
export type Series = { key: string; label: string; column: ResultColumn };

const isValue = (c: ResultColumn) => c.id.startsWith("m") || c.id.startsWith("c");

/** The series key a dimension's Other draws as. */
export const OTHER_KEY = "other";

const isAll = (cell: ResultCell) => isMark(cell) && cell.mark === "all";

/**
 * Chart data from an answer. The first non-value column is the x axis (the time bucket when
 * there is one). With more key columns, the first value (the first calc, when there are calcs)
 * is split into one series per combination of the others ("Design · High"), and Other is one
 * more series; otherwise every value column is its own series. Points and series are keyed by
 * raw values, so two that read alike stay apart. Other on the x axis is one more point; totals
 * are not drawn.
 */
export function toSeries(
	answer: Pick<TileAnswer, "columns" | "rows">,
	format: CellFormat = {},
): Drawn {
	const at = new Map<string, number>();
	const drawn = drawSeries(answer, format, (point, key, row) => {
		at.set(`${String(point)}|${key}`, row);
	});
	return {
		...drawn,
		rowAt: (point, key) => {
			const index = typeof point === "number" ? point : drawn.points.indexOf(point);
			return at.get(`${String(index)}|${key}`) ?? at.get(`${String(index)}|*`);
		},
	};
}

/**
 * What a chart draws, and the way back from any chart kit's point to the answer's row:
 * `rowAt(point, seriesKey)` gives the row's index in `answer.rows` (for a drill), or undefined
 * for a point no row stands behind.
 */
export type Drawn = {
	points: Point[];
	series: Series[];
	split: boolean;
	rowAt: (point: number | Point, seriesKey: string) => number | undefined;
};

function drawSeries(
	answer: Pick<TileAnswer, "columns" | "rows">,
	format: CellFormat,
	seen: (point: number, key: string, row: number) => void,
): Omit<Drawn, "rowAt"> {
	const keyCount = answer.columns.filter((c) => !isValue(c)).length;
	// A calc (a share, a change) is what the person added the widget to see, so a chart draws
	// its calcs when it has any; the measures they read stay in the table and the tooltip. The
	// two never share an axis, since they read on different scales.
	const all = answer.columns.slice(keyCount);
	const calcs = all.filter((c) => c.id.startsWith("c"));
	const values = calcs.length > 0 ? calcs : all;
	const rows = answer.rows
		.map((row, index) => ({ row, index }))
		.filter(({ row }) => !row.some((cell) => isAll(cell)));
	// A key with no value is a group of its own, named as tables name it ("No assignee").
	const keyText = (cell: ResultCell, column: ResultColumn | undefined) => {
		if (cell !== null && cell !== "") return formatCell(cell, column, format);
		const words = format.messages ?? ENGLISH;
		return column === undefined ? words.empty : words.drillNone(column.label);
	};
	const xOf = (row: ResultRows[number]) => keyText(row[0] ?? null, answer.columns[0]);
	if (keyCount < 2) {
		const series = values.map((column) => ({ key: column.id, label: column.label, column }));
		const points = rows.map(({ row, index }, i) => {
			seen(i, "*", index);
			return {
				x: keyCount === 0 ? "" : xOf(row),
				...Object.fromEntries(
					values.map((c) => [c.id, plotValue(row[answer.columns.indexOf(c)] ?? null)]),
				),
			};
		});
		return { points, series, split: false };
	}
	return splitSeries(rows, { answer, keyCount, value: values[0], keyText, xOf, seen });
}

type SplitInput = {
	answer: Pick<TileAnswer, "columns" | "rows">;
	keyCount: number;
	value: ResultColumn | undefined;
	keyText: (cell: ResultCell, column: ResultColumn | undefined) => string;
	xOf: (row: ResultRows[number]) => string;
	seen: (point: number, key: string, row: number) => void;
};

/** One value split into a series per combination of the keys after the first. */
function splitSeries(
	rows: readonly { row: ResultRows[number]; index: number }[],
	{ answer, keyCount, value: first, keyText, xOf, seen }: SplitInput,
): Omit<Drawn, "rowAt"> {
	if (first === undefined) return { points: [], series: [], split: true };
	const valueAt = answer.columns.indexOf(first);
	// Points and series are told apart by their raw values, never by their labels: two years'
	// "Nov 1" are two points, and "None" the value is not an empty key.
	const byX = new Map<string, { point: Point; at: number }>();
	const names = new Map<string, string>();
	for (const { row, index } of rows) {
		const splitCells = row.slice(1, keyCount);
		const key = splitKey(splitCells);
		names.set(
			key,
			splitCells.map((cell, i) => keyText(cell ?? null, answer.columns[i + 1])).join(" · "),
		);
		const xKey = JSON.stringify(row[0] ?? null);
		const slot = byX.get(xKey) ?? { point: { x: xOf(row) }, at: byX.size };
		slot.point[key] = plotValue(row[valueAt] ?? null);
		byX.set(xKey, slot);
		seen(slot.at, key, index);
	}
	// Other is the last segment, whatever order the rows came in.
	const series = [...names]
		.map(([key, label]) => ({ key, label, column: first }))
		.toSorted((a, b) => Number(a.key === OTHER_KEY) - Number(b.key === OTHER_KEY));
	return { points: [...byX.values()].map((slot) => slot.point), series, split: true };
}

/** A series' key from its split cells: Other stays "other", any value is its raw JSON. */
function splitKey(cells: readonly ResultCell[]): string {
	const [only] = cells;
	if (cells.length === 1 && only !== undefined && isMark(only)) return only.mark;
	return `s${JSON.stringify(cells.length === 1 ? (only ?? null) : cells)}`;
}

/**
 * The row of the answer behind a point of any chart kit's series, by the point's place (or the
 * point) and the series key; undefined for a point no row stands behind. Pass it to
 * `drill.open(row, series.column.id)` to open what is behind the point.
 */
export const rowAt = (drawn: Drawn, point: number | Point, seriesKey: string): number | undefined =>
	drawn.rowAt(point, seriesKey);
