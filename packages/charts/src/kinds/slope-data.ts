import { arrowed, changeWritten, movedAsWritten, orderAsWritten, signed } from "../data/format";
import { keyOf } from "../data/rows";
import type { Measure } from "../data/types";
import type { DumbbellRow, Says } from "./dumbbell-data";

// The rows of a slope chart before any is drawn. It takes a dumbbell's rows (a name, a value
// then, a value now) and reads them for their order: each side's rows ranked by their value
// there, the place each holds, how many places a row moved between the two, and how the value's
// own change is written. Places are counted over every row given, so a place is the same
// whatever room the picture has.

/**
 * What a slope chart is read by: how a value and its change are written (as a dumbbell's are),
 * and what its two columns are called ("Last quarter", "This quarter").
 */
export type Reads = Says & { fromLabel: string; toLabel: string };

/** A side of the chart: the order then (`from`, on the left) or the order now (`to`, on the right). */
export type End = "from" | "to";

/** The other side of a side. */
export const across = (end: End): End => (end === "from" ? "to" : "from");

/** A row on one side: its value there, and the place it holds; none for Other, which is never ranked. */
export type Placed = { row: DumbbellRow; value: number; place: number | undefined };

/** How a side is ranked: how its values are written, and which way is first. */
type Ranks = Pick<Measure, "text" | "better">;

/**
 * A side's rows in its order: those with a value there, the highest first, or the lowest when
 * the measure says down is better. Two values that read alike share a place, and the row after
 * them takes the place it would have had with no tie (2, 2, 4): a reader cannot tell which of
 * two equal numbers is ahead. Rows of one place keep the order given. Other is what was left
 * over, so it holds no place and is last.
 */
export function ranked(rows: readonly DumbbellRow[], end: End, reads: Ranks): Placed[] {
	const valued = rows.flatMap((row, at) => {
		const value = row[end];
		return value === null ? [] : [{ row, value, at }];
	});
	const way = reads.better === "down" ? -1 : 1;
	const sorted = valued
		.filter((one) => one.row.other !== true)
		.toSorted((a, b) => way * (b.value - a.value) || a.at - b.at);
	const places: number[] = [];
	for (const [i, one] of sorted.entries()) {
		const before = sorted[i - 1];
		const tied = before !== undefined && orderAsWritten(before.value, one.value, reads.text) === 0;
		places.push(tied ? (places[i - 1] ?? i + 1) : i + 1);
	}
	const placed = sorted.map((one, i) => ({ ...one, place: places[i] ?? i + 1 }));
	return [
		...placed.toSorted((a, b) => a.place - b.place || a.at - b.at),
		...valued.filter((one) => one.row.other === true).map((one) => ({ ...one, place: undefined })),
	].map(({ row, value, place }) => ({ row, value, place }));
}

/** The two orders of some rows, and the place each row holds in each. */
export type Orders = {
	from: Placed[];
	to: Placed[];
	/** A row's place on a side: none where it has no value there, or is Other. */
	place: (row: DumbbellRow, end: End) => number | undefined;
};

/** Both sides ranked (`ranked`), each over every row given. */
export function ordersOf(rows: readonly DumbbellRow[], reads: Ranks): Orders {
	const from = ranked(rows, "from", reads);
	const to = ranked(rows, "to", reads);
	const places = {
		from: new Map(from.map((one) => [one.row, one.place])),
		to: new Map(to.map((one) => [one.row, one.place])),
	};
	return { from, to, place: (row, end) => places[end].get(row) };
}

/**
 * How many places a row moved up the order from then to now, below zero for down; none unless
 * it holds a place on both sides.
 */
export function movedOf(row: DumbbellRow, orders: Orders): number | undefined {
	const from = orders.place(row, "from");
	const to = orders.place(row, "to");
	return from === undefined || to === undefined ? undefined : from - to;
}

/**
 * The places moved as written: an arrow up or down the order and how many ("↑ 3"), and a bare 0
 * for a row that kept its place, so every row with two places says something.
 */
export const movedText = (moved: number) => arrowed(moved, String(Math.abs(moved)));

/**
 * The value's own change as written, signed the way it went ("+590", "−4 pts"), by the shared
 * rule: a share's change in points when the host says how, and not at all otherwise; any other
 * measure's as the measure writes its size. A change that reads as none is written as the
 * measure writes zero. Nothing when a value is missing.
 */
export function changeText(row: DumbbellRow, says: Says): string | undefined {
	const { from, to } = row;
	if (from === null || to === null) return undefined;
	const { measure } = says;
	const { text, sign } = changeWritten({ from, to }, measure, {
		points: says.points,
		own: () => {
			const went = movedAsWritten(from, to, measure.text);
			return { text: measure.text(went === 0 ? 0 : Math.abs(to - from)), sign: went };
		},
	});
	return text === undefined ? undefined : signed(sign, text);
}

/** Whether a row is one the chart is about: every row, or with a focus only the rows in it. */
export const inFocus = (row: DumbbellRow, focus: readonly string[] | undefined) =>
	focus === undefined || focus.includes(keyOf(row));

/** The rows with a value on both sides that hold places: the ones whose order can be compared. */
export const wholeRows = (rows: readonly DumbbellRow[]) =>
	rows.filter((row) => row.other !== true && row.from !== null && row.to !== null);

/** The fewest rows with both values a slope chart draws: one alone has no order to change. */
export const LEAST_ROWS = 2;

/** How many rows are on one side only, by the side they are not in, and how many have no value at all. */
export const missingOf = (rows: readonly DumbbellRow[]) => ({
	from: rows.filter((row) => row.from === null && row.to !== null).length,
	to: rows.filter((row) => row.to === null && row.from !== null).length,
	both: rows.filter((row) => row.from === null && row.to === null).length,
});
