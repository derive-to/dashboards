import {
	type DrillCrumb,
	type ResultCell,
	type ResultColumn,
	roleOf,
	type TileAnswer,
} from "@derive-to/dashboards-core";
import { rawCellText } from "../format";

// The row of a tile a drill's first step names. A drill opened from a link (Share, a reload,
// Back to another row's) was not clicked here, so no mark was kept for it; but its answer names
// its first step, each field with its value, and a tile's row is its fields' values. Where
// exactly one row has those values in those fields, that row is the mark. Anything less sure
// (a step of Other or a search, two rows alike)
// names no row: no mark is better than the wrong one.

type Answer = Pick<TileAnswer, "columns" | "rows" | "time">;

/** A column that says which group or period a row is of, not one of its values. */
const isKey = (column: ResultColumn) => {
	const role = roleOf(column);
	return role !== "measure" && role !== "calc";
};

const isTime = (column: ResultColumn) => roleOf(column) === "time";

/** The steps a first step is made of, where each names one field's value; none where any part names something else. */
function partsOf(crumb: DrillCrumb): readonly DrillCrumb[] | undefined {
	if (crumb.previous === true) return undefined;
	const parts = crumb.parts ?? [crumb];
	return parts.every((part) => part.kind === "group" || part.kind === "time") ? parts : undefined;
}

/** A group's value as text to compare by; a value of nothing is itself, and a total or Other is no value. */
function groupText(cell: ResultCell | undefined): string | undefined {
	if (cell === null) return "\u0000none";
	return rawCellText(cell);
}

/** When a row's period starts, from the answer's own buckets by the cell's label; else the cell read as a time. */
function startOf(answer: Answer, cell: ResultCell | undefined): number {
	const label = rawCellText(cell);
	const bucket = answer.time?.buckets.find((one) => one.label === label);
	return Date.parse(bucket?.from ?? label ?? "");
}

/** Whether a row's cell in a column is what a part of the step names. */
function agrees(
	answer: Answer,
	at: { cell: ResultCell | undefined; column: ResultColumn },
	part: DrillCrumb,
) {
	if (part.label !== at.column.label || (part.kind === "time") !== isTime(at.column)) return false;
	if (part.kind === "time")
		return startOf(answer, at.cell) === Date.parse(rawCellText(part.value) ?? "");
	const text = groupText(at.cell);
	if (text === undefined) return false;
	const wanted = groupText(part.value);
	// The step names a value shown as another (an id by its name) by that name, as the tile shows it.
	return text === wanted || (wanted !== undefined && at.column.labels?.[text] === wanted);
}

/**
 * The place in `answer.rows` of the one row a drill's first step names: every field of the
 * step is one of the row's own, with the step's value in it, and the row has no other. None
 * where no row is so named, or more than one.
 */
export function rowNamed(answer: Answer, first?: DrillCrumb): number | undefined {
	const parts = first === undefined ? undefined : partsOf(first);
	const keys = answer.columns.flatMap((column, i) => (isKey(column) ? [{ column, i }] : []));
	if (parts === undefined || parts.length !== keys.length) return undefined;
	const named = answer.rows.flatMap((row, place) =>
		keys.every(({ column, i }) =>
			parts.some((part) => agrees(answer, { cell: row[i], column }, part)),
		)
			? [place]
			: [],
	);
	return named.length === 1 ? named[0] : undefined;
}
