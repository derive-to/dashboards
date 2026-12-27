import { EngineError } from "../../error/refusal";
import type { MeasureDef, Model } from "../../model/types";
import type { WireFilter } from "../filter";
import type { CalcAlias, MeasureAlias, WireQuery } from "../types";
import { drillMeasure, lineMeasure, operandSet, rowsMeasure } from "./line";
import { minName, ROW_COUNT } from "./synthetic";
import { type Drill, MAX_KEPT_GROUPS } from "./types";

const anded = (set: WireQuery, parts: readonly (WireFilter | undefined)[]): WireQuery => {
	const kept = parts.filter((f): f is WireFilter => f !== undefined);
	const [only, ...more] = kept;
	const { filters: _f, ...rest } = set;
	if (only === undefined) return rest;
	return { ...rest, filters: more.length === 0 ? only : { all: kept } };
};

/** Filters ANDed into one, or none. */
const andAll = (parts: readonly (WireFilter | undefined)[]): WireFilter | undefined => {
	const kept = parts.filter((f): f is WireFilter => f !== undefined);
	const [only, ...more] = kept;
	return more.length === 0 ? only : { all: kept };
};

/**
 * The population a line reads: the rows behind the drill that the line counts. It ANDs the
 * line's own filter, its measure's `where` (a ratio's denominator's; with `numerator`, its
 * numerator's too), and, for a measure of a field, that the field is set: read by a predicate
 * of the drill's own (`dd_set_...`), whether or not the field may be shown, so the population
 * never depends on what a viewer may see. Breakdown, Over time and Items all read it, and the
 * drill law checks it against the oracle. A comparison is not part of it.
 */
export function population(
	model: Model,
	set: WireQuery,
	drill: Drill,
	numerator?: boolean,
): WireQuery {
	const time =
		set.time === undefined
			? {}
			: { time: { dimension: set.time.dimension, range: set.time.range } };
	return anded({ ...set, ...time }, [
		set.filters,
		lineFilter(model, set, drill, { numerator: numerator === true }),
	]);
}

/** A line's own filter, its rows' `where`, its operand set, and its numerator's `where`; none for a formula. */
export function lineFilter(
	model: Model,
	set: WireQuery,
	drill: Drill,
	only?: { numerator?: boolean; operand?: boolean },
): WireFilter | undefined {
	const line = lineMeasure(model, set, drill);
	if (line === undefined) return undefined;
	const rows = rowsMeasure(model, set.source, line);
	if (rows === undefined)
		throw new EngineError(
			"SELECTION_INVALID",
			"The ratio's denominator is not a measure of its source.",
		);
	const where = "where" in rows.def ? rows.def.where : undefined;
	const operand = only?.operand === false ? undefined : operandFilter(model, set.source, rows.name);
	const extra = only?.numerator === true ? numeratorWhere(model, set.source, line.def) : undefined;
	return andAll([line.entry.filter, where, operand, extra]);
}

/** The filter "the operand is set", for a measure that counts only rows with a value. */
function operandFilter(model: Model, source: string, name: string): WireFilter | undefined {
	const isSet = operandSet(model, source, name);
	return isSet === undefined ? undefined : { member: isSet, op: "equals", values: [true] };
}

/** A ratio's numerator `where`, for the Only filter. */
function numeratorWhere(model: Model, source: string, def: MeasureDef) {
	if (def.kind !== "ratio") return;
	// The numerator's rows: its condition, and its counted field set (as the flag reads them).
	const top = model.sources[source]?.measures[def.numerator];
	const where = top !== undefined && "where" in top ? top.where : undefined;
	return andAll([where, operandFilter(model, source, def.numerator)]);
}

/** The row count over a filter, as one more measure of a query. */
const counted = (set: WireQuery, id: MeasureAlias, filter: WireFilter | undefined) => ({
	id,
	measure: `${set.source}.${ROW_COUNT}`,
	...(filter === undefined ? {} : { filter }),
});

/**
 * The line's value and how many rows are behind it, in one read: the drill's query with the row
 * count over the line's population (`dd_rows` with the line's filter) as one more measure, and,
 * for a line that counts only rows whose field is set, the rows whether or not it is (`all`).
 * Aliases are returned so each count is read by name.
 */
export function summaryQuery(
	model: Model,
	set: WireQuery,
	drill: Drill,
): { query: WireQuery; count: MeasureAlias; all?: MeasureAlias } {
	const count: MeasureAlias = `m${set.measures.length + 1}`;
	const filter = lineFilter(model, set, drill);
	const loose = lineFilter(model, set, drill, { operand: false });
	const measures = [...set.measures, counted(set, count, filter)];
	if (JSON.stringify(loose) === JSON.stringify(filter))
		return { query: { ...set, measures }, count };
	const all: MeasureAlias = `m${set.measures.length + 2}`;
	return { query: { ...set, measures: [...measures, counted(set, all, loose)] }, count, all };
}

/**
 * The step before a sum's value, with its least row value, so a share of it is shown only
 * when no row can be negative: a parent of 50 made of 100 and -50 has no 200% child.
 */
export function parentQuery(
	model: Model,
	parent: WireQuery,
	drill: Drill,
): { query: WireQuery; least?: MeasureAlias } {
	const line = lineMeasure(model, parent, drill);
	const name = line?.def.kind === "sum" ? minName(line.name) : undefined;
	const measure = name === undefined ? undefined : model.sources[parent.source]?.measures[name];
	if (line === undefined || measure === undefined) return { query: parent };
	const least: MeasureAlias = `m${parent.measures.length + 1}`;
	const entry = {
		id: least,
		measure: `${parent.source}.${name}`,
		...(line.entry.filter === undefined ? {} : { filter: line.entry.filter }),
	};
	return { query: { ...parent, measures: [...parent.measures, entry] }, least };
}

/** How a Breakdown reads: the comparison it shows the change against, and a search in its field. */
export type BreakdownOptions = {
	compare?: NonNullable<WireQuery["time"]>["compare"];
	search?: string;
	/** The line does not add up (an average, a ratio): its groups rank by their row count. */
	rankByRows?: boolean;
	/** The most groups it reads; `MAX_KEPT_GROUPS` when not given. */
	groups?: number;
};

/** The order a Breakdown ranks its groups by: the line when it adds up, else the row count. */
function ranking(rows: WireQuery, by: MeasureAlias | CalcAlias, byRows: boolean) {
	if (!byRows) return { measures: rows.measures, order: [{ by, dir: "desc" as const }] };
	const count: MeasureAlias = `m${rows.measures.length + 1}`;
	return {
		measures: [...rows.measures, { id: count, measure: `${rows.source}.${ROW_COUNT}` }],
		order: [{ by: count, dir: "desc" as const }],
	};
}

/**
 * The rows behind a drill broken down by one field: its top groups (as many as an Other that
 * still opens can leave out), then Other, ranked by the
 * line when it adds up, else by the rows behind each (Rules, section 6: never by an average).
 * With a comparison, each group's value now, before (`c1`) and its change (`c2`), the groups
 * that moved most first (`c3`). With a search, only the groups whose value contains it.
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
		limit: options.groups ?? MAX_KEPT_GROUPS,
		other: true,
	};
	if (options.compare === undefined || rows.time === undefined || by.startsWith("c"))
		return { ...base, ...ranking(rows, by, options.rankByRows === true) };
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

/**
 * A distinct count's items, one page: its distinct values (never "not set": a distinct count
 * skips it), each with its row count, most rows first then by value, so pages never overlap.
 * It reads `take` past `skip`, and one more to say whether a page follows.
 */
export function distinctQuery(
	rows: WireQuery,
	field: string,
	page: { skip: number; take: number },
): WireQuery {
	const all = countQuery(rows);
	return {
		...anded(all, [all.filters, { member: field, op: "set", values: [] }]),
		dimensions: [{ id: "d1", member: field }],
		order: [
			{ by: "m1", dir: "desc" },
			{ by: "d1", dir: "asc" },
		],
		limit: page.skip + page.take + 1,
	};
}
