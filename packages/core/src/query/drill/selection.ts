import { isMark } from "../../result/marks";
import type { ResultCell, ResultColumn, ResultRows } from "../../result/types";
import { nextBucketStart } from "../../time/bucket";
import { formatTextTime, type Micros, parseDate, parseTextTime } from "../../time/instant";
import type { Span } from "../../time/range";
import { startOfDate } from "../../time/zone";
import type { Primitive } from "../../types/primitives";
import type { Calendar, Cell, Grain } from "../types";
import { type DrillStep, MAX_KEPT_GROUPS, type Selection } from "./types";

/** An answer as it was drawn: its columns and rows, its resolved range and its calendar. */
export type Drawn = {
	columns: readonly ResultColumn[];
	rows: ResultRows;
	span?: Span;
	calendar: Calendar;
};

/** The instant a bucket's label starts at: a local date in the zone, or an hour's instant. */
function labelStart(label: string, grain: Grain, calendar: Calendar): Micros | undefined {
	if (grain === "hour") return parseTextTime(label);
	const date = parseDate(label);
	return date === undefined ? undefined : startOfDate(date, calendar.timezone);
}

/** A time point's step: its bucket's exact window from the engine's calendar, cut to the range. */
function bucketStep(drawn: Drawn, column: ResultColumn, cell: ResultCell): DrillStep | undefined {
	if (column.member === undefined || column.grain === undefined || typeof cell !== "string")
		return undefined;
	const start = labelStart(cell, column.grain, drawn.calendar);
	if (start === undefined) return undefined;
	const end = nextBucketStart(start, column.grain, drawn.calendar);
	const from = Math.max(start, drawn.span?.from ?? start);
	const to = Math.min(end, drawn.span?.to ?? end);
	return { bucket: { member: column.member, from: formatTextTime(from), to: formatTextTime(to) } };
}

type Parts = { group: { member: string; value: Primitive }[]; others: number[] };

/** The group values and Other marks of a row's dimension cells; undefined when one cannot drill. */
function groupParts(
	columns: readonly ResultColumn[],
	row: readonly ResultCell[],
): Parts | undefined {
	const parts: Parts = { group: [], others: [] };
	for (const [i, column] of columns.entries()) {
		const cell = row[i] ?? null;
		if (!column.id.startsWith("d")) continue;
		if (column.member === undefined) return undefined;
		if (isMark(cell)) {
			if (cell.mark === "other") parts.others.push(i);
		} else if (typeof cell === "object" && cell !== null) return undefined;
		else parts.group.push({ member: column.member, value: cell });
	}
	return parts;
}

/** A row's plain values at some columns; undefined when one is a mark or an exact number. */
function plainAt(row: readonly ResultCell[], at: readonly number[]): Primitive[] | undefined {
	const cells = at.map((i) => row[i] ?? null);
	return cells.every((c): c is Primitive => typeof c !== "object" || c === null)
		? cells
		: undefined;
}

/**
 * An Other row's step: the exact groups its limit kept, read from the answer's own rows (each
 * once). Undefined past `MAX_KEPT_GROUPS`, so a link never carries a long list.
 */
function otherStep(drawn: Drawn, at: readonly number[]): DrillStep | undefined {
	const kept = new Map<string, Primitive[]>();
	for (const row of drawn.rows) {
		const values = plainAt(row, at);
		if (values !== undefined) kept.set(JSON.stringify(values), values);
	}
	if (kept.size > MAX_KEPT_GROUPS) return undefined;
	const members = at.map((i) => drawn.columns[i]?.member ?? "");
	return { other: { members, kept: [...kept.values()] } };
}

/** The row's own value of each line, by column id: what was clicked. */
function clickedOf(columns: readonly ResultColumn[], row: readonly ResultCell[]) {
	const clicked: Record<string, Cell> = {};
	for (const [i, column] of columns.entries()) {
		const cell = row[i] ?? null;
		if ((column.id.startsWith("m") || column.id.startsWith("c")) && !isMark(cell))
			clicked[column.id] = cell;
	}
	return clicked;
}

/**
 * What a click on one row of an answer selects: its time bucket's exact window, the values of
 * the fields it groups by (a total's folded fields left out, so a total selects its row, its
 * column or the whole tile), and Other with the exact groups its limit kept. Undefined for a
 * row that cannot drill: a field the answer does not name, or Other past its cap.
 */
export function rowSelection(drawn: Drawn, row: readonly ResultCell[]): Selection | undefined {
	const time = timeSteps(drawn, row);
	const parts = groupParts(drawn.columns, row);
	if (time === undefined || parts === undefined) return undefined;
	const other = parts.others.length === 0 ? [] : otherStep(drawn, parts.others);
	if (other === undefined) return undefined;
	const steps: DrillStep[] = [
		...time,
		...(parts.group.length === 0 ? [] : [{ group: parts.group }]),
		...[other].flat(),
	];
	return { steps, clicked: clickedOf(drawn.columns, row) };
}

/** A row's time step, if the answer has a bucket column; undefined when its label does not read. */
function timeSteps(drawn: Drawn, row: readonly ResultCell[]): DrillStep[] | undefined {
	const at = drawn.columns.findIndex((c) => c.id === "t");
	const bucket = drawn.columns[at];
	if (bucket === undefined) return [];
	const step = bucketStep(drawn, bucket, row[at] ?? null);
	return step === undefined ? undefined : [step];
}
