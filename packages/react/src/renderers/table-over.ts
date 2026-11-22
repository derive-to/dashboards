import {
	type ResultCell,
	type ResultColumn,
	roleOf,
	type TileAnswer,
	wholeAnswer,
} from "@derive-to/dashboards-core";
import { plotValue } from "../format";

// A table over time and the whole (`time.whole`). Its rows are the whole's: each group over the
// whole range, as a headline beside its weeks. The buckets beside them are what a small chart
// in a row draws (`display.trend`), found by the row's groups.

/**
 * The answer a table draws: the whole's rows in the whole's columns (the answer's without the
 * time column) when the answer has a whole, else the answer itself. The rows are the answer's
 * own, so a click on one still finds what it opens.
 */
export function tableAnswer(answer: TileAnswer): TileAnswer {
	const whole = wholeAnswer(answer);
	return whole === undefined ? answer : { ...answer, columns: whole.columns, rows: whole.rows };
}

/** A row's groups as one text, which its buckets are found by: exact values are told by their text. */
const groupsOf = (cells: readonly ResultCell[], places: readonly number[]) =>
	JSON.stringify(places.map((at) => cells[at] ?? null));

/** The places of the columns rows are grouped by. */
const groupPlaces = (columns: readonly ResultColumn[]) =>
	columns.flatMap((column, at) => (roleOf(column) === "dimension" ? [at] : []));

/** A row's values over the answer's time buckets, in time order: no value where it has no row. */
export type Course = readonly (number | null)[];

/** What a small chart is read from: the buckets, the places of the time column and of the value, and the whole. */
type Bucketed = {
	buckets: readonly { label: string }[];
	time: number;
	value: number;
	whole: { columns: readonly ResultColumn[] };
};

function bucketsOf(answer: TileAnswer, id: string): Bucketed | undefined {
	const buckets = answer.time?.buckets ?? [];
	const time = answer.columns.findIndex((column) => roleOf(column) === "time");
	const value = answer.columns.findIndex((column) => column.id === id);
	const whole = wholeAnswer(answer);
	if (buckets.length === 0 || time < 0 || value < 0 || whole === undefined) return undefined;
	return { buckets, time, value, whole };
}

/**
 * Each group's values of one column over the answer's time buckets, read by a row of the
 * whole: none for an answer with no buckets or no such column, and none for a row whose groups
 * have no bucket.
 */
export function coursesOf(
	answer: TileAnswer,
	id: string,
): ((row: readonly ResultCell[]) => Course | undefined) | undefined {
	const read = bucketsOf(answer, id);
	if (read === undefined) return undefined;
	const placeOf = new Map(read.buckets.map((bucket, i) => [bucket.label, i]));
	const places = groupPlaces(answer.columns);
	const courses = new Map<string, (number | null)[]>();
	for (const cells of answer.rows) {
		// A bucket is named by its label, which is text: a row with any other cell there is of no bucket.
		const label = cells[read.time];
		const at = typeof label === "string" ? placeOf.get(label) : undefined;
		if (at === undefined) continue;
		const key = groupsOf(cells, places);
		const course = courses.get(key) ?? read.buckets.map(() => null);
		course[at] = plotValue(cells[read.value] ?? null);
		courses.set(key, course);
	}
	const wholePlaces = groupPlaces(read.whole.columns);
	return (row) => courses.get(groupsOf(row, wholePlaces));
}

/**
 * Each row's row in the comparison period, found by its groups: for a table over the whole, in
 * the comparison's whole; for one with no time buckets, in the comparison's rows. None for an
 * answer that compares with no period, and none for rows that are buckets themselves: a bucket
 * of the period before is not found by a bucket's name.
 */
export function beforeOf(
	answer: TileAnswer,
): ((row: readonly ResultCell[]) => readonly ResultCell[] | undefined) | undefined {
	const whole = wholeAnswer(answer);
	const bucketed = whole === undefined && answer.columns.some((c) => roleOf(c) === "time");
	const rows = whole === undefined ? answer.compare?.rows : answer.compare?.whole?.rows;
	if (rows === undefined || bucketed) return undefined;
	const places = groupPlaces(whole?.columns ?? answer.columns);
	const before = new Map(rows.map((cells) => [groupsOf(cells, places), cells]));
	return (row) => before.get(groupsOf(row, places));
}
