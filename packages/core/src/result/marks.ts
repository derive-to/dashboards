import type { Cell, Mark, ResultCell, ResultRows, WireQuery } from "../query/types";

/**
 * An answer as an engine computes it: its groups, and its folded rows each in their own set.
 * Other and totals hold `[bucket?, ...values]`; segment Other holds the groups' layout with a
 * null where its dimension folds.
 */
export type Levels = {
	rows: readonly (readonly Cell[])[];
	other?: readonly (readonly Cell[])[] | undefined;
	totals?: readonly (readonly Cell[])[] | undefined;
	segmentOther?: readonly (readonly Cell[])[] | undefined;
};

const OTHER: Mark = { mark: "other" };
const ALL: Mark = { mark: "all" };

/** Whether a result cell is a mark rather than a value. */
export const isMark = (cell: ResultCell): cell is Mark =>
	typeof cell === "object" && cell !== null && "mark" in cell;

/** A folded row in the groups' layout: after its bucket, one mark per dimension. */
function folded(query: WireQuery, row: readonly Cell[], mark: Mark): ResultCell[] {
	const at = query.time?.grain === undefined ? 0 : 1;
	const marks = (query.dimensions ?? []).map(() => mark);
	return [...row.slice(0, at), ...marks, ...row.slice(at)];
}

/** A segment Other row with its folded dimension's cell marked. */
function segmentRow(query: WireQuery, row: readonly Cell[]): ResultCell[] {
	const index = (query.dimensions ?? []).findIndex((d) => d.other === true);
	const at = (query.time?.grain === undefined ? 0 : 1) + index;
	return row.map((cell, i) => (i === at ? OTHER : cell));
}

/**
 * Every row of an answer in one list and one layout: groups, then segment Other, then
 * Other, then totals. Without dimensions a total is the group itself, so it is not repeated.
 */
export function markedRows(query: WireQuery, levels: Levels): ResultRows {
	const grouped = (query.dimensions ?? []).length > 0;
	return [
		...levels.rows,
		...(levels.segmentOther ?? []).map((row) => segmentRow(query, row)),
		...(levels.other ?? []).map((row) => folded(query, row, OTHER)),
		...(grouped ? (levels.totals ?? []).map((row) => folded(query, row, ALL)) : []),
	];
}
