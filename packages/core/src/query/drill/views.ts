import { recordDimensions, resolveMeasure } from "../../model/member";
import type { MeasureDef, Model } from "../../model/types";
import type { WireFilter } from "../filter";
import type { CalcAlias, MeasureAlias, WireQuery } from "../types";
import type { Drill, DrillCan, DrillSemantics } from "./types";

/** Breakdown draws the top groups and puts the rest in Other. */
export const BREAKDOWN_TOP = 10;

/** A line's alias, `m1` or `c1`, read from a drill; undefined for anything else. */
function lineAlias(text: string): MeasureAlias | CalcAlias | undefined {
	if (!/^[mc][1-9]\d*$/u.test(text)) return undefined;
	const n = Number(text.slice(1));
	return text.startsWith("m") ? `m${n}` : `c${n}`;
}

/** The line a drill reads: the one clicked, or the tile's only measure. */
export function drillMeasure(set: WireQuery, drill: Drill): MeasureAlias | CalcAlias | undefined {
	if (drill.measure !== undefined) return lineAlias(drill.measure);
	return set.measures.length === 1 && set.calc === undefined ? "m1" : undefined;
}

type Line = { entry: WireQuery["measures"][number]; def: MeasureDef };

/** The measure a drill's line is, with its definition; none for a formula. */
function lineMeasure(model: Model, set: WireQuery, drill: Drill): Line | undefined {
	const line = drillMeasure(set, drill);
	if (line === undefined || line.startsWith("c")) return undefined;
	const entry = set.measures[Number(line.slice(1)) - 1];
	const def = entry === undefined ? undefined : resolveMeasure(model, set.source, entry.measure);
	return entry === undefined || def === undefined ? undefined : { entry, def };
}

/** The measure whose rows a line reads: a ratio's are its denominator's. */
function rowsMeasure(model: Model, source: string, def: MeasureDef): MeasureDef {
	if (def.kind !== "ratio") return def;
	return model.sources[source]?.measures[def.denominator] ?? def;
}

/** The dimension that reads a column, when the model has one; never a sensitive or hidden one. */
function columnDimension(model: Model, source: string, column: string): string | undefined {
	const dims = model.sources[source]?.dimensions ?? {};
	const found = Object.entries(dims).find(
		([, d]) =>
			"column" in d &&
			d.column === column &&
			d.kind !== "time" &&
			d.sensitive !== true &&
			d.hidden !== true,
	);
	return found === undefined ? undefined : `${source}.${found[0]}`;
}

/** The field a measure adds up or ranks (`of`), as a dimension, when it is a plain column. */
function valueField(model: Model, source: string, def: MeasureDef): string | undefined {
	return "of" in def && typeof def.of === "string"
		? columnDimension(model, source, def.of)
		: undefined;
}

/**
 * The population a line reads: the rows behind the drill that the line counts. It ANDs the
 * line's own filter, its measure's `where` (a ratio's denominator's), and, for a measure of a
 * field, that the field is set. Breakdown, Over time and Items all read it, and the drill law
 * checks it against the oracle.
 */
export function population(model: Model, set: WireQuery, drill: Drill): WireQuery {
	const found = lineMeasure(model, set, drill);
	const rows = found === undefined ? undefined : rowsMeasure(model, set.source, found.def);
	const where = rows !== undefined && "where" in rows ? rows.where : undefined;
	const field = rows === undefined ? undefined : valueField(model, set.source, rows);
	const operand: WireFilter | undefined =
		field === undefined ? undefined : { member: field, op: "set", values: [] };
	const parts = [set.filters, found?.entry.filter, where, operand].filter(
		(f): f is WireFilter => f !== undefined,
	);
	const [only, ...more] = parts;
	const { filters: _f, ...rest } = set;
	if (only === undefined) return rest;
	return { ...rest, filters: more.length === 0 ? only : { all: parts } };
}

/** What a line's rows are, how its Items read, and whether it lists any. */
export type LineSemantics = {
	semantics: DrillSemantics;
	items: DrillCan;
	/** The field each item shows as its value: the summed or ranked field, or the distinct one. */
	value?: string;
	/** Items sorted by that value, highest first. */
	ranked?: true;
};

const off = (reason: string): DrillCan => ({ ok: false, reason });
const ON: DrillCan = { ok: true };
const NON_NULL = new Set(["avg", "min", "max", "percentile"]);

/** A distinct count's semantics: its distinct values, when the model shows the field. */
function distinctSemantics(model: Model, source: string, column: string): LineSemantics {
	const value = columnDimension(model, source, column);
	if (value === undefined)
		return { semantics: "distinct", items: off("Its distinct field is not one the model shows.") };
	return { semantics: "distinct", items: ON, value };
}

/** What each kind of measure's drill shows (Rules, section 2). */
export function lineSemantics(model: Model, set: WireQuery, drill: Drill): LineSemantics {
	const found = lineMeasure(model, set, drill);
	if (found === undefined)
		return {
			semantics: "expression",
			items: off("A formula is computed from other lines: see Explanation."),
		};
	const { def } = found;
	if ("partitionBy" in def && def.partitionBy !== undefined)
		return { semantics: "rows", items: off("A snapshot measure lists no rows yet.") };
	if (def.kind === "ratio") return { semantics: "ratio", items: ON };
	if (def.kind === "count" && def.distinct !== undefined)
		return distinctSemantics(model, set.source, def.distinct);
	return fieldSemantics(model, set.source, def);
}

/** A count, a sum, or an average, min, max or percentile: rows, with the field they add up or rank. */
function fieldSemantics(model: Model, source: string, def: MeasureDef): LineSemantics {
	const value = valueField(model, source, def);
	const nonNull = NON_NULL.has(def.kind);
	return {
		semantics: nonNull ? "non-null" : "rows",
		items: ON,
		...(value === undefined ? {} : { value }),
		...(nonNull && value !== undefined ? { ranked: true as const } : {}),
	};
}

/** The rows behind a drill broken down by one field: its top groups by the line, then Other. */
export function breakdownQuery(set: WireQuery, member: string, drill: Drill): WireQuery {
	const by = drillMeasure(set, drill) ?? "m1";
	return {
		...set,
		dimensions: [{ id: "d1", member }],
		order: [{ by, dir: "desc" }],
		limit: BREAKDOWN_TOP,
		other: true,
	};
}

/** The source's plain count, as a measure id; undefined when it has none. */
function plainCount(model: Model, source: string): string | undefined {
	const measures = model.sources[source]?.measures ?? {};
	const name = Object.entries(measures).find(
		([, m]) => m.kind === "count" && m.distinct === undefined && m.where === undefined,
	)?.[0];
	return name === undefined ? undefined : `${source}.${name}`;
}

/** How many rows a population holds, by a plain count of the source; undefined when it has none. */
export function countQuery(model: Model, rows: WireQuery): WireQuery | undefined {
	const measure = plainCount(model, rows.source);
	if (measure === undefined) return undefined;
	const { calc: _c, order: _o, limit: _l, other: _ot, total: _t, dimensions: _d, ...rest } = rows;
	return { ...rest, measures: [{ id: "m1", measure }] };
}

/** A distinct count's items: its distinct values, each with its row count, most rows first. */
export function distinctQuery(model: Model, rows: WireQuery, field: string): WireQuery | undefined {
	const counted = countQuery(model, rows);
	if (counted === undefined) return undefined;
	return {
		...counted,
		dimensions: [{ id: "d1", member: field }],
		order: [{ by: "m1", dir: "desc" }],
	};
}

/**
 * The columns and order a drill's items show: the source's record columns less the fields the
 * path fixes (every item has the same value there), with the line's value field, ordered by it,
 * highest first, for an average, percentile, min or max; else the source's record order.
 */
export function itemsShape(model: Model, set: WireQuery, drill: Drill, line: LineSemantics) {
	const fixed = new Set(
		drill.steps.flatMap((s) => ("group" in s ? s.group.map((g) => g.member) : [])),
	);
	const source = set.source;
	const shown = recordDimensions(model, source).filter((n) => !fixed.has(`${source}.${n}`));
	const value = line.value?.split(".").at(-1);
	const columns = value === undefined || shown.includes(value) ? shown : [...shown, value];
	const ranked = line.ranked === true && value !== undefined;
	return { columns, ...(ranked ? { order: [[value, "desc"] as const] } : {}) };
}
