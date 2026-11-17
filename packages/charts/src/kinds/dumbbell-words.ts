import type { Header, Measure } from "../data/types";
import type { HoverStop } from "../scene/types";
import { changePaint, type DumbbellRow, type RowAt } from "./dumbbell-row";

// What a dumbbell's rows say besides their marks: the order they are drawn in, what a pointer
// finds on each, and the sentence that says what moved most. A change is said in points when
// the chart is told how (a share's change is points, not a share), and otherwise as its two
// values, so "+10%" is never written where ten points are meant.

type Words = Header & {
	measure: Measure;
	fromLabel: string;
	toLabel: string;
	points?: (change: number) => string;
};

/** A row's change, from then to now; nothing when an end is missing. */
const changeOf = (row: DumbbellRow) =>
	row.from === null || row.to === null ? undefined : row.to - row.from;

/** A change as points when the chart says how to write them, else its two values: 78% → 88%. */
const changeText = (row: { from: number; to: number }, options: Words) =>
	options.points === undefined
		? `${options.measure.text(row.from)} → ${options.measure.text(row.to)}`
		: options.points(row.to - row.from);

/** The rows in drawing order: by the value now or the change, largest first, or as given. */
export function ordered(
	rows: readonly DumbbellRow[],
	sort: "to" | "change" | "given",
): DumbbellRow[] {
	const key = (row: DumbbellRow) => (sort === "to" ? (row.to ?? undefined) : changeOf(row));
	const rank = (row: DumbbellRow) => (sort === "given" ? 0 : key(row) === undefined ? 1 : 0);
	const by = (a: DumbbellRow, b: DumbbellRow) =>
		sort === "given" ? 0 : (key(b) ?? 0) - (key(a) ?? 0);
	return rows
		.map((row, index) => ({ row, index }))
		.toSorted((a, b) => rank(a.row) - rank(b.row) || by(a.row, b.row) || a.index - b.index)
		.map(({ row }) => row);
}

/** Beside the value now: the value then, and the change in points or as its two values. */
function asideOf(row: DumbbellRow, options: Words): string {
	const { measure, fromLabel } = options;
	const then = row.from === null ? "" : `${fromLabel} ${measure.text(row.from)}`;
	if (row.from === null || row.to === null) return then;
	const both = { from: row.from, to: row.to };
	// With no points, the two values are the change: the value then is already among them.
	return options.points === undefined
		? `${fromLabel} ${changeText(both, options)}`
		: `${then}, ${changeText(both, options)}`;
}

/** What a pointer finds on a row: the value now, with the value then and the change beside it. */
export function stopOf(row: DumbbellRow, how: { at: RowAt; options: Words }): HoverStop {
	const { at, options } = how;
	const { measure } = options;
	const y = at.box.y + at.box.height / 2;
	const color = changePaint(row, at);
	const item = (label: string, value: number, aside?: string) => ({
		key: row.label,
		label,
		value: measure.text(value),
		color,
		x: at.x(value),
		y,
		...(aside === undefined ? {} : { aside }),
	});
	const aside = asideOf(row, options);
	const items =
		row.to === null
			? row.from === null
				? []
				: [item(options.fromLabel, row.from)]
			: [item(options.toLabel, row.to, aside === "" ? undefined : aside)];
	const x = row.to ?? row.from;
	return { x: x === null ? at.min : at.x(x), y, title: row.label, band: at.box, items };
}

/** The row that moved furthest either way; the first among equals. */
function movedMost(rows: readonly DumbbellRow[]): DumbbellRow | undefined {
	let most: DumbbellRow | undefined;
	let size = -1;
	for (const row of rows) {
		const change = changeOf(row);
		if (change !== undefined && Math.abs(change) > size) {
			most = row;
			size = Math.abs(change);
		}
	}
	return most;
}

/**
 * What a dumbbell shows, how many of its rows are drawn when not all are, and which row moved
 * most of all of them. The words are English for now; the words drawn come from `Words`.
 */
export function summaryOf(rows: readonly DumbbellRow[], options: Words, shown: number): string {
	const { measure } = options;
	const all = String(rows.length);
	const drawn = shown < rows.length ? `, ${String(shown)} of ${all} shown` : "";
	const count = `${all} ${rows.length === 1 ? "row" : "rows"}${drawn}`;
	const head = `Dumbbell chart of ${measure.label}, ${options.fromLabel} against ${options.toLabel}, ${count}.`;
	const most = movedMost(rows);
	if (most === undefined || most.from === null || most.to === null) return head;
	const points = options.points === undefined ? "" : ` (${options.points(most.to - most.from)})`;
	return `${head} Moved most: ${most.label}, from ${measure.text(most.from)} to ${measure.text(most.to)}${points}.`;
}
