import {
	isMark,
	type Receipt,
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
 * there is one). With a second key column, the first value is split into one series per
 * value of it, and Other in that column is one more series; otherwise every value column is
 * its own series. Other on the x axis is one more point; totals are not drawn.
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
	const first = values[0];
	if (first === undefined) return { points: [], series: [], split: true };
	const byX = new Map<string, Point>();
	const names = new Map<string, string>();
	for (const { row, index } of rows) {
		const split = row[1] ?? null;
		const key = isMark(split) ? split.mark : `s${JSON.stringify(split)}`;
		names.set(key, keyText(split, answer.columns[1]));
		const point = byX.get(xOf(row)) ?? { x: xOf(row) };
		point[key] = plotValue(row[keyCount] ?? null);
		byX.set(xOf(row), point);
		seen([...byX.keys()].indexOf(xOf(row)), key, index);
	}
	// Other is the last segment, whatever order the rows came in.
	const series = [...names]
		.map(([key, label]) => ({ key, label, column: first }))
		.toSorted((a, b) => Number(a.key === OTHER_KEY) - Number(b.key === OTHER_KEY));
	return { points: [...byX.values()], series, split: true };
}

/**
 * The row of the answer behind a point of any chart kit's series, by the point's place (or the
 * point) and the series key; undefined for a point no row stands behind. Pass it to
 * `drill.open(row, series.column.id)` to open what is behind the point.
 */
export const rowAt = (drawn: Drawn, point: number | Point, seriesKey: string): number | undefined =>
	drawn.rowAt(point, seriesKey);

const DAY = 86_400_000;
const DAYS: Partial<Record<string, number>> = { day: 1, week: 7 };
const MONTHS: Partial<Record<string, number>> = { month: 1, quarter: 3, year: 12 };

/** A calendar date ("2026-11-16") as the UTC midnight that names it. */
const dateOf = (text: string) => {
	const [year = 0, month = 1, day = 1] = text.slice(0, 10).split("-").map(Number);
	return Date.UTC(year, month - 1, day);
};

/** Where a bucket that starts on a calendar date ends, at its grain; none for a grain it cannot step. */
function bucketEnd(start: number, grain: string): number | undefined {
	const days = DAYS[grain];
	if (days !== undefined) return start + days * DAY;
	const months = MONTHS[grain];
	if (months === undefined) return undefined;
	const at = new Date(start);
	return Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + months, at.getUTCDate());
}

/** An instant as the calendar day it falls on in a zone, named as a bucket names its day. */
const dayIn = (instant: string, timeZone: string) =>
	new Intl.DateTimeFormat("en-CA", {
		timeZone,
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
	}).format(new Date(instant));

/**
 * Whether the answer's last time bucket is still running: the range ends before the bucket
 * does, as this week does on its Monday. Its value is not final, so a chart marks it rather
 * than draw it as a fall.
 */
export function lastBucketOpen(
	answer: Pick<TileAnswer, "columns" | "rows"> & { receipt: Pick<Receipt, "range" | "calendar"> },
): boolean {
	const grain = answer.columns[0]?.grain;
	const to = answer.receipt.range?.to;
	const last = answer.rows.findLast((row) => typeof row[0] === "string")?.[0];
	if (grain === undefined || to === undefined || typeof last !== "string") return false;
	if (!/^\d{4}-\d{2}-\d{2}/u.test(last)) return false;
	const end = bucketEnd(dateOf(last), grain);
	return end !== undefined && dateOf(dayIn(to, answer.receipt.calendar.timezone)) + DAY < end;
}
