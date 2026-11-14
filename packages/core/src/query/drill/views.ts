import { recordDimensions, resolveMeasure } from "../../model/member";
import type { MeasureDef, Model } from "../../model/types";
import type { WireFilter } from "../filter";
import type { CalcAlias, MeasureAlias, WireQuery } from "../types";
import type { Drill, ItemsOff } from "./types";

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

/** The measure a drill's line is, with its definition; none for a formula. */
function lineMeasure(
	model: Model,
	set: WireQuery,
	drill: Drill,
): { entry: WireQuery["measures"][number]; def: MeasureDef } | undefined {
	const line = drillMeasure(set, drill);
	if (line === undefined || line.startsWith("c")) return undefined;
	const entry = set.measures[Number(line.slice(1)) - 1];
	const def = entry === undefined ? undefined : resolveMeasure(model, set.source, entry.measure);
	return entry === undefined || def === undefined ? undefined : { entry, def };
}

/** The measure whose rows a line counts: a ratio's are its denominator's. */
function rowsMeasure(model: Model, source: string, def: MeasureDef): MeasureDef {
	if (def.kind !== "ratio") return def;
	return model.sources[source]?.measures[def.denominator] ?? def;
}

/** Why a drill's line lists no items, if it does not: a distinct count, or a formula. */
export function itemsOff(model: Model, set: WireQuery, drill: Drill): ItemsOff | undefined {
	const line = drillMeasure(set, drill);
	if (line?.startsWith("c") === true) return "formula";
	const found = lineMeasure(model, set, drill);
	if (found === undefined) return undefined;
	const rows = rowsMeasure(model, set.source, found.def);
	return rows.kind === "count" && rows.distinct !== undefined ? "distinct" : undefined;
}

/**
 * The rows a drill's line reads: the rows behind it that the line counts, its own filter and
 * its measure's `where` ANDed on (a ratio's denominator's). Breakdown, Over time and Items all
 * read these, so each adds up to the line's own value.
 */
export function lineQuery(model: Model, set: WireQuery, drill: Drill): WireQuery {
	const found = lineMeasure(model, set, drill);
	const rows = found === undefined ? undefined : rowsMeasure(model, set.source, found.def);
	const where = rows !== undefined && "where" in rows ? rows.where : undefined;
	const parts = [set.filters, found?.entry.filter, where].filter(
		(f): f is WireFilter => f !== undefined,
	);
	const [only, ...more] = parts;
	const { filters: _f, ...rest } = set;
	if (only === undefined) return rest;
	return { ...rest, filters: more.length === 0 ? only : { all: parts } };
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

/** How many rows a drill lists, by a plain count of the source; undefined when it has none. */
export function countQuery(model: Model, rows: WireQuery): WireQuery | undefined {
	const measures = model.sources[rows.source]?.measures ?? {};
	const name = Object.entries(measures).find(
		([, m]) => m.kind === "count" && m.distinct === undefined && m.where === undefined,
	)?.[0];
	if (name === undefined) return undefined;
	const { calc: _c, ...rest } = rows;
	return { ...rest, measures: [{ id: "m1", measure: `${rows.source}.${name}` }] };
}

/** The dimension that shows a measure's own column (`of`), so an item shows what it adds. */
function ofDimension(model: Model, source: string, def: MeasureDef): string | undefined {
	if (!("of" in def) || typeof def.of !== "string") return undefined;
	const dims = model.sources[source]?.dimensions ?? {};
	return Object.entries(dims).find(
		([, d]) =>
			d.kind === "number" && d.column === def.of && d.sensitive !== true && d.hidden !== true,
	)?.[0];
}

const RANKED = new Set(["avg", "percentile", "min", "max"]);

/**
 * The columns and order a drill's items show: the source's record columns less the fields the
 * path fixes (every item has the same value there), with the line's own column, ordered by it,
 * highest first, for an average, percentile, min or max; else the source's record order.
 */
export function itemsShape(model: Model, set: WireQuery, drill: Drill) {
	const fixed = new Set(
		drill.steps.flatMap((s) => ("group" in s ? s.group.map((g) => g.member) : [])),
	);
	const shown = recordDimensions(model, set.source).filter((n) => !fixed.has(`${set.source}.${n}`));
	const found = lineMeasure(model, set, drill);
	const of = found === undefined ? undefined : ofDimension(model, set.source, found.def);
	const columns = of === undefined || shown.includes(of) ? shown : [...shown, of];
	const ranked = of !== undefined && found !== undefined && RANKED.has(found.def.kind);
	return { columns, ...(ranked ? { order: [[of, "desc"] as const] } : {}) };
}
