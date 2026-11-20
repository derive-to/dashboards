import type { DrillReason } from "../../error/codes";
import { roleOf } from "../../result/columns";
import { isMark } from "../../result/marks";
import type { ResultCell, ResultColumn, ResultRows } from "../../result/types";
import { labelStart, nextBucketStart } from "../../time/bucket";
import { earliest, formatTextTime, latest, parseTextTime } from "../../time/instant";
import type { Span } from "../../time/range";

/** A resolved range's instants; none when it is absent or does not read. */
function spanOf(range: Drawn["range"]): Span | undefined {
	const from = range === undefined ? undefined : parseTextTime(range.from);
	const to = range === undefined ? undefined : parseTextTime(range.to);
	return from === undefined || to === undefined ? undefined : { from, to };
}

import type { Primitive } from "../../types/primitives";
import type { Calendar, Cell } from "../types";
import { type Cuts, type DrillStep, MAX_KEPT_GROUPS, type Selection } from "./types";

/** A drawn answer's column. One sealed by an earlier release has no `role`, only its id. */
type DrawnColumn = Omit<ResultColumn, "role"> & { role?: ResultColumn["role"] };

/** An answer as it was drawn: its columns and rows, its resolved range and its calendar. */
export type Drawn = {
	columns: readonly DrawnColumn[];
	rows: ResultRows;
	/**
	 * The answer's resolved range (its receipt's), as text time: sealed into a drill token as
	 * text, so an instant keeps every microsecond through JSON.
	 */
	range?: { from: string; to: string };
	calendar: Calendar;
	/** The query has a limit of its own with Other: an all-Other row is that limit's Other. */
	limited?: boolean;
	/** What each dimension's own limit kept, from the engine (`Ran.cuts`). */
	cuts?: Cuts;
	/** The answer was cut at the row cap: no kept set read from it is whole. */
	truncated?: boolean;
	/** The search the answer was read under, which its Other keeps. */
	search?: { member: string; text: string };
};

/** A drawn column with its role: its own, or for one an earlier release sealed, its id's. */
const withRole = (c: DrawnColumn): ResultColumn => ({ ...c, role: roleOf(c) });

/** A drawn answer whose every column has its role. */
type Read = Omit<Drawn, "columns"> & { columns: readonly ResultColumn[] };

/** A time point's step: its bucket's exact window from the engine's calendar, cut to the range. */
function bucketStep(drawn: Read, column: ResultColumn, cell: ResultCell): DrillStep | undefined {
	if (column.member === undefined || column.grain === undefined || typeof cell !== "string")
		return undefined;
	const start = labelStart(cell, column.grain, drawn.calendar);
	if (start === undefined) return undefined;
	const end = nextBucketStart(start, column.grain, drawn.calendar);
	const span = spanOf(drawn.range);
	const from = latest(start, span?.from ?? start);
	const to = earliest(end, span?.to ?? end);
	return {
		bucket: {
			member: column.member,
			from: formatTextTime(from),
			to: formatTextTime(to),
			grain: column.grain,
		},
	};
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
		if (column.role !== "dimension") continue;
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

/** A selection, or why a mark does not open. */
export type Picked = { selection: Selection } | { refused: DrillReason };

type OtherStep = { steps: DrillStep[] } | { refused: DrillReason };

/** The longest a kept set may be as text, so a sealed selection stays inside the path's cap. */
const MAX_KEPT_TEXT = 4000;

/** An Other step from its kept tuples; refused past `MAX_KEPT_GROUPS` or the text cap. */
function keptStep(members: readonly string[], kept: readonly (readonly Primitive[])[]): OtherStep {
	if (kept.length > MAX_KEPT_GROUPS) return { refused: "OTHER_TOO_LARGE" };
	if (JSON.stringify(kept).length > MAX_KEPT_TEXT) return { refused: "OTHER_TOO_LARGE" };
	return { steps: [{ other: { members, kept } }] };
}

/** A dimension's own limit's Other: the rows outside every value the engine kept for it. */
function segmentStep(drawn: Read, at: number): OtherStep {
	const column = drawn.columns[at];
	// Dimension columns come in the query's order, so a column's place among them is its index.
	const index = drawn.columns.slice(0, at).filter((c) => c.role === "dimension").length;
	const kept = drawn.cuts?.segments.find(([i]) => i === index)?.[1];
	if (column?.member === undefined || kept === undefined) return { refused: "OTHER_CUT" };
	const values = kept.flatMap((v) => (typeof v === "object" && v !== null ? [] : [[v]]));
	if (values.length !== kept.length) return { refused: "OTHER_CUT" };
	return keptStep([column.member], values);
}

/**
 * The query's own limit's Other: the rows in none of the groups it kept. Its rows are every
 * group it kept, so the kept set is read from them, but only when that is the whole set: not
 * past the row cap, and not when a kept group is itself a dimension's Other (two cuts).
 */
function queryOtherStep(drawn: Read, at: readonly number[]): OtherStep {
	if (drawn.truncated === true) return { refused: "OTHER_CUT" };
	const kept = new Map<string, Primitive[]>();
	for (const row of drawn.rows) {
		if (at.every((i) => isMark(row[i] ?? null))) continue;
		const values = plainAt(row, at);
		if (values === undefined) return { refused: "OTHER_CUT" };
		kept.set(JSON.stringify(values), values);
	}
	const members = at.map((i) => drawn.columns[i]?.member);
	if (members.some((m) => m === undefined)) return { refused: "OTHER_CUT" };
	return keptStep(
		members.filter((m): m is string => m !== undefined),
		[...kept.values()],
	);
}

/**
 * An Other row's steps: the query limit's Other when every dimension is Other and the query has
 * a limit of its own, else each dimension's own Other; under a search, the search too, so the
 * Other of a searched Breakdown stays the searched rows. Refused when a kept set is not whole.
 */
function otherSteps(drawn: Read, others: readonly number[], dims: number): OtherStep {
	if (drawn.truncated === true) return { refused: "OTHER_CUT" };
	const search = drawn.search === undefined ? [] : [{ search: drawn.search }];
	const parts =
		drawn.limited === true && others.length === dims
			? [queryOtherStep(drawn, others)]
			: others.map((i) => segmentStep(drawn, i));
	const refused = parts.find((p) => "refused" in p);
	if (refused !== undefined) return refused;
	return { steps: [...search, ...parts.flatMap((p) => ("steps" in p ? p.steps : []))] };
}

/** The row's own value of each line, by column id: what was clicked. */
function clickedOf(columns: readonly ResultColumn[], row: readonly ResultCell[]) {
	const clicked: Record<string, Cell> = {};
	for (const [i, column] of columns.entries()) {
		const cell = row[i] ?? null;
		if ((column.role === "measure" || column.role === "calc") && !isMark(cell))
			clicked[column.id] = cell;
	}
	return clicked;
}

/**
 * What a click on one row of an answer selects: its time bucket's exact window, the values of
 * the fields it groups by (a total's folded fields left out, so a total selects its row, its
 * column or the whole tile), and Other with the exact groups its limit kept. Refused, with the
 * reason, for a row that cannot drill: a field the answer does not name, or an Other whose
 * kept set is too large or not whole.
 */
export function rowSelection(given: Drawn, row: readonly ResultCell[]): Picked {
	const drawn = { ...given, columns: given.columns.map((c) => withRole(c)) };
	const time = timeSteps(drawn, row);
	const parts = groupParts(drawn.columns, row);
	if (time === undefined || parts === undefined) return { refused: "OTHER_CUT" };
	const dims = drawn.columns.filter((c) => c.role === "dimension").length;
	const other = parts.others.length === 0 ? { steps: [] } : otherSteps(drawn, parts.others, dims);
	if ("refused" in other) return other;
	const steps: DrillStep[] = [
		...time,
		...(parts.group.length === 0 ? [] : [{ group: parts.group }]),
		...other.steps,
	];
	return { selection: { steps, clicked: clickedOf(drawn.columns, row) } };
}

/** A row's time step, if the answer has a bucket column; undefined when its label does not read. */
function timeSteps(drawn: Read, row: readonly ResultCell[]): DrillStep[] | undefined {
	const at = drawn.columns.findIndex((c) => c.role === "time");
	const bucket = drawn.columns[at];
	if (bucket === undefined) return [];
	const step = bucketStep(drawn, bucket, row[at] ?? null);
	return step === undefined ? undefined : [step];
}
