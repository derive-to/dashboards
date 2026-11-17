import type { Header, Measure } from "../data/types";
import type { HoverStop } from "../scene/types";
import { changePaint, type DumbbellRow, type RowAt } from "./dumbbell-row";

// What a dumbbell's rows say besides their marks: the order they are drawn in, what a pointer
// finds on each, and the sentence that says what moved most.

type Words = Header & { measure: Measure; fromLabel: string; toLabel: string };

/** A row's change, from then to now; nothing when an end is missing. */
const changeOf = (row: DumbbellRow) =>
	row.from === null || row.to === null ? undefined : row.to - row.from;

/** A change with its sign written out: +4.2K, −310. */
const signed = (change: number, measure: Measure) =>
	`${change > 0 ? "+" : change < 0 ? "−" : ""}${measure.text(Math.abs(change))}`;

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

/** What a pointer finds on a row: the value now, with the value then and the change beside it. */
export function stopOf(row: DumbbellRow, how: { at: RowAt; options: Words }): HoverStop {
	const { at, options } = how;
	const { measure } = options;
	const y = at.box.y + at.box.height / 2;
	const change = changeOf(row);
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
	const then = row.from === null ? undefined : `${options.fromLabel} ${measure.text(row.from)}`;
	const aside = [then, change === undefined ? undefined : signed(change, measure)]
		.filter((part) => part !== undefined)
		.join(", ");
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

/** What a dumbbell shows, and which row moved most. */
export function summaryOf(rows: readonly DumbbellRow[], options: Words): string {
	const { measure } = options;
	const count = `${String(rows.length)} ${rows.length === 1 ? "row" : "rows"}`;
	const head = `Dumbbell chart of ${measure.label}, ${options.fromLabel} against ${options.toLabel}, ${count}.`;
	const most = movedMost(rows);
	if (most === undefined || most.from === null || most.to === null) return head;
	const change = signed(most.to - most.from, measure);
	return `${head} Moved most: ${most.label}, from ${measure.text(most.from)} to ${measure.text(most.to)} (${change}).`;
}
