import type { Model } from "../../model/types";
import type { WireFilter } from "../filter";
import type { WireQuery } from "../types";
import { drillMeasure, lineMeasure, rowsMeasure, valueField } from "./line";
import { ROW_COUNT } from "./synthetic";
import type { Drill } from "./types";

/** Breakdown draws the top groups and puts the rest in Other. */
export const BREAKDOWN_TOP = 10;

const anded = (set: WireQuery, parts: readonly (WireFilter | undefined)[]): WireQuery => {
	const kept = parts.filter((f): f is WireFilter => f !== undefined);
	const [only, ...more] = kept;
	const { filters: _f, ...rest } = set;
	if (only === undefined) return rest;
	return { ...rest, filters: more.length === 0 ? only : { all: kept } };
};

/**
 * The population a line reads: the rows behind the drill that the line counts. It ANDs the
 * line's own filter, its measure's `where` (a ratio's denominator's; with `numerator`, its
 * numerator's too), and, for a measure of a field, that the field is set. Breakdown, Over time
 * and Items all read it, and the drill law checks it against the oracle. A comparison is not
 * part of it: its rows are the period asked.
 */
export function population(
	model: Model,
	set: WireQuery,
	drill: Drill,
	numerator?: boolean,
): WireQuery {
	const line = lineMeasure(model, set, drill);
	const time =
		set.time === undefined
			? {}
			: { time: { dimension: set.time.dimension, range: set.time.range } };
	const parts = line === undefined ? [] : lineFilters(model, set.source, line, numerator === true);
	return anded({ ...set, ...time }, [set.filters, ...parts]);
}

/** A line's own filters: its filter, its rows' `where`, its field set, and its numerator's `where`. */
function lineFilters(
	model: Model,
	source: string,
	line: NonNullable<ReturnType<typeof lineMeasure>>,
	numerator: boolean,
): (WireFilter | undefined)[] {
	const rows = rowsMeasure(model, source, line);
	const where = "where" in rows.def ? rows.def.where : undefined;
	const value = valueField(model, source, rows);
	const operand: WireFilter | undefined =
		value === undefined ? undefined : { member: value, op: "set", values: [] };
	const top =
		line.def.kind === "ratio" && numerator
			? model.sources[source]?.measures[line.def.numerator]
			: undefined;
	const extra = top !== undefined && "where" in top ? top.where : undefined;
	return [line.entry.filter, where, operand, extra];
}

/** How a Breakdown reads: the comparison it shows the change against, and a search in its field. */
export type BreakdownOptions = {
	compare?: NonNullable<WireQuery["time"]>["compare"];
	search?: string;
};

/**
 * The rows behind a drill broken down by one field: its top groups by the line, then Other.
 * With a comparison, each group's value now, before (`c1`) and its change (`c2`), the groups
 * that moved most first (`c3`, the change's size). With a search, only the groups whose value
 * contains it.
 */
export function breakdownQuery(
	rows: WireQuery,
	member: string,
	drill: Drill,
	options: BreakdownOptions = {},
): WireQuery {
	const by = drillMeasure(rows, drill) ?? "m1";
	const searched =
		options.search === undefined || options.search === ""
			? rows
			: anded(rows, [rows.filters, { member, op: "contains", values: [options.search] }]);
	const base = {
		...searched,
		dimensions: [{ id: "d1" as const, member }],
		limit: BREAKDOWN_TOP,
		other: true,
	};
	if (options.compare === undefined || rows.time === undefined || by.startsWith("c"))
		return { ...base, order: [{ by, dir: "desc" }] };
	const now = { ref: by } as const;
	const before = { ref: by, of: "previous" } as const;
	return {
		...base,
		time: { ...rows.time, compare: options.compare },
		calc: [
			{ id: "c1", formula: before, label: "Before" },
			{ id: "c2", formula: { op: "-", args: [now, before] }, label: "Change" },
			{
				id: "c3",
				formula: { op: "abs", args: [{ op: "-", args: [now, before] }] },
				label: "Size of change",
			},
		],
		order: [{ by: "c3", dir: "desc" }],
	};
}

/** How many rows a population holds: every source's rows counted (`dd_rows`, in a drill's model). */
export function countQuery(rows: WireQuery): WireQuery {
	const { calc: _c, order: _o, limit: _l, other: _ot, total: _t, dimensions: _d, ...rest } = rows;
	return { ...rest, measures: [{ id: "m1", measure: `${rows.source}.${ROW_COUNT}` }] };
}

/** A distinct count's items: its distinct values, each with its row count, most rows first. */
export function distinctQuery(rows: WireQuery, field: string): WireQuery {
	return {
		...countQuery(rows),
		dimensions: [{ id: "d1", member: field }],
		order: [{ by: "m1", dir: "desc" }],
	};
}
