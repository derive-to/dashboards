import { DRILL_REASONS, type DrillReason } from "../../error/codes";
import { isDrillField, mergesBySum, parseMemberId, resolveMeasure } from "../../model/member";
import { keptBack, sensitiveNames } from "../../model/sensitive";
import type { MeasureDef, Model, Numeric } from "../../model/types";
import { memberLabel } from "../../result/columns";
import { canonical } from "../../value/canonical";
import { aliasPart, lineAlias } from "../alias";
import type { CalcAlias, MeasureAlias, WireQuery } from "../types";
import { operandColumn } from "./operand";
import { flagName, isDistinctField, setName, valueName } from "./synthetic";
import type { Drill, DrillCan, DrillSemantics } from "./types";

/** The line a drill reads: the one clicked, or the tile's only measure. */
export function drillMeasure(set: WireQuery, drill: Drill): MeasureAlias | CalcAlias | undefined {
	if (drill.measure !== undefined) return lineAlias(drill.measure);
	return set.measures.length === 1 && (set.calc ?? []).length === 0 ? "m1" : undefined;
}

/** A drill's line as a measure: its entry, its definition and its name; none for a formula. */
export type Line = { entry: WireQuery["measures"][number]; def: MeasureDef; name: string };

/** The line a drill reads, as a measure of the query; none for a formula or an unknown line. */
export function lineMeasure(model: Model, set: WireQuery, drill: Drill): Line | undefined {
	const line = drillMeasure(set, drill);
	if (line === undefined) return undefined;
	const part = aliasPart(line);
	if (part.kind !== "measure") return undefined;
	const entry = set.measures[part.index];
	if (entry === undefined) return undefined;
	const def = resolveMeasure(model, set.source, entry.measure);
	const name = parseMemberId(entry.measure)?.name;
	return def === undefined || name === undefined ? undefined : { entry, def, name };
}

/** The measure whose rows a line reads, with its name: a ratio's are its denominator's. */
export function rowsMeasure(
	model: Model,
	source: string,
	line: Line,
): { def: MeasureDef; name: string } | undefined {
	const { def } = line;
	if (def.kind !== "ratio") return line;
	const denominator = model.sources[source]?.measures[def.denominator];
	return denominator === undefined ? undefined : { def: denominator, name: def.denominator };
}

/** A field of the source by its name, when the model (with a drill's own fields) has it. */
const field = (model: Model, source: string, name: string) =>
	model.sources[source]?.dimensions[name] === undefined ? undefined : `${source}.${name}`;

/** The column a measure reads row by row: a sum's, an average's, a distinct count's. */

/**
 * The field a measure adds up or ranks, to show: a number field the model shows on its column,
 * else the drill's own field of that column (`dd_value_...`, exact as stored). None when the
 * column is kept back (a sensitive or hidden member reads it).
 */
function valueField(
	model: Model,
	source: string,
	m: { def: MeasureDef; name: string },
): string | undefined {
	const { def } = m;
	if (!("of" in def) || typeof def.of !== "string") return undefined;
	// Rows that carry no measure values show none and rank by none, whatever field reads its column.
	if (model.sources[source]?.records?.values === false) return undefined;
	return shownOn(model, source, def.of, true) ?? field(model, source, valueName(m.name));
}

/**
 * The predicate field "the measure's operand is set" (`dd_set_...`), apart from whether the
 * operand may be shown: the rows an average or a distinct count reads are those, whoever asks.
 */
export const operandSet = (model: Model, source: string, name: string) =>
	field(model, source, setName(name));

/**
 * A field the model shows on a column (a number one, when asked), never time or hidden, nor
 * sensitive: marked so, or on a column a sensitive member reads.
 */
function shownOn(
	model: Model,
	source: string,
	column: string,
	numberOnly: boolean,
): string | undefined {
	const dims = model.sources[source]?.dimensions ?? {};
	const sensitive = sensitiveNames(model, source);
	const shown = Object.entries(dims).find(
		([name, d]) =>
			!isDrillField(name) &&
			"column" in d &&
			d.column === column &&
			d.kind !== "time" &&
			(!numberOnly || d.kind === "number") &&
			!sensitive.has(name) &&
			d.hidden !== true,
	);
	return shown === undefined ? undefined : `${source}.${shown[0]}`;
}

/** What a line's rows are, how its Items read, and whether it lists any. */
export type LineSemantics = {
	semantics: DrillSemantics;
	items: DrillCan;
	/** The field each item shows as its value: the summed or ranked field, or the distinct one. */
	value?: string;
	/** Items sorted by that value, highest first. */
	ranked?: true;
	/** A percentile's fraction, for the marker row ("90% took less than 4h"). */
	percentile?: number;
	/** When the value is a drill's own field (stored text), how its digits read. */
	stored?: { numeric?: Numeric };
	/** A ratio's numerator: its label, and the field that says a row is in it. */
	numerator?: { label: string; flag?: string };
	/** The line adds up across groups (a count, a sum): a share of the step before means something. */
	additive: boolean;
	/** Its rows can only add to it: a count. A sum's may be negative. */
	counted: boolean;
	/**
	 * The count has a condition of its own (`where`): it counts some of its source's rows, so
	 * what one row of the source is called does not name what it counts.
	 */
	conditional?: true;
};

const off = (code: DrillReason): DrillCan => ({ ok: false, code, reason: DRILL_REASONS[code] });
const ON: DrillCan = { ok: true };
const NON_NULL: Readonly<Record<string, true>> = Object.freeze({
	avg: true,
	min: true,
	max: true,
	percentile: true,
});

const counts = (def: MeasureDef) => def.kind === "count" && def.distinct === undefined;

/** A ratio's semantics: its denominator's rows, each marked when it is also in the numerator. */
function ratioSemantics(model: Model, source: string, line: Line): LineSemantics {
	const { def } = line;
	const base = { semantics: "ratio" as const, additive: false, counted: false };
	if (def.kind !== "ratio") return { ...base, items: ON };
	const measures = model.sources[source]?.measures;
	const numerator = measures?.[def.numerator];
	if (!rateOfRows(numerator, measures?.[def.denominator]))
		return { ...base, items: off("RATIO_NOT_ROWS") };
	const label = memberLabel(def.numerator, numerator?.label);
	const flag = field(model, source, flagName(line.name));
	return { ...base, items: ON, numerator: { label, ...(flag === undefined ? {} : { flag }) } };
}

/** A count of rows: no field of its own (a sum, a distinct count) to read per row. */
const rowCount = (m: MeasureDef | undefined): m is MeasureDef & { kind: "count" } =>
	m?.kind === "count" && m.distinct === undefined;

/**
 * Whether a ratio is a rate of rows (won deals of closed deals): both lines count rows and every
 * numerator row is a denominator row (the denominator's condition is none, or one the numerator's
 * holds too). Only then does listing the denominator's rows, the numerator's marked, explain it.
 */
function rateOfRows(numerator: MeasureDef | undefined, denominator: MeasureDef | undefined) {
	if (!rowCount(numerator) || !rowCount(denominator)) return false;
	const below = denominator.where;
	if (below === undefined) return true;
	const top = numerator.where;
	const parts = top === undefined ? [] : "all" in top ? top.all : [top];
	const conditions = new Set(parts.map((part) => canonical(part)));
	const required = "all" in below ? below.all : [below];
	return (
		conditions.has(canonical(below)) || required.every((part) => conditions.has(canonical(part)))
	);
}

/** What each kind of measure's drill shows (Rules, section 2). */
export function lineSemantics(model: Model, set: WireQuery, drill: Drill): LineSemantics {
	const line = lineMeasure(model, set, drill);
	if (line === undefined)
		return {
			semantics: "expression",
			items: off("FORMULA_ITEMS"),
			additive: false,
			counted: false,
		};
	const { def } = line;
	const additive = mergesBySum(def);
	if ("partitionBy" in def && def.partitionBy !== undefined)
		return { semantics: "rows", items: off("SNAPSHOT"), additive: false, counted: false };
	if (def.kind === "ratio") return ratioSemantics(model, set.source, line);
	if (def.kind === "count" && def.distinct !== undefined)
		return distinctSemantics(model, set.source, def.distinct);
	return {
		...valueSemantics(model, set.source, line),
		additive,
		counted: counts(def),
		...(counts(def) && def.where !== undefined ? { conditional: true as const } : {}),
	};
}

/**
 * A distinct count's semantics: its distinct values, by a field the model shows on its column,
 * or by the drill's own field of it, which exists only where the model declares a dimension on
 * that column (`distinctOwner`). With neither, nobody lists the values.
 */
function distinctSemantics(model: Model, source: string, column: string): LineSemantics {
	const shown = shownOn(model, source, column, false);
	const own = model.sources[source]?.dimensions;
	const dd = Object.entries(own ?? {}).find(
		([n, d]) => isDistinctField(n) && "column" in d && d.column === column,
	)?.[0];
	const value = shown ?? (dd === undefined ? undefined : `${source}.${dd}`);
	const base = { semantics: "distinct" as const, additive: false, counted: false };
	return value === undefined
		? { ...base, items: off("DISTINCT_HIDDEN") }
		: { ...base, items: ON, value };
}

/**
 * Whether a measure's operand is kept back (its column is read but not shown), so its rows are
 * not listed. Rows that carry no values (`records.values: false`) are listed all the same.
 */
const operandKept = (model: Model, source: string, def: MeasureDef, value: string | undefined) => {
	const operand = operandColumn(def);
	const own = model.sources[source];
	if (operand === undefined || own === undefined) return false;
	// Rows that carry no values show no value by design: kept back only where a field hides it.
	return own.records?.values === false ? keptBack(model, source, operand) : value === undefined;
};

/** A count's, sum's or ranked measure's semantics: its rows, with the field it reads. */
function valueSemantics(model: Model, source: string, line: Line) {
	const { def } = line;
	const value = valueField(model, source, line);
	const nonNull = Object.hasOwn(NON_NULL, def.kind);
	const own = value === `${source}.${valueName(line.name)}`;
	const hidden = operandKept(model, source, def, value);
	return {
		semantics: nonNull ? ("non-null" as const) : ("rows" as const),
		// Rows whose operand is kept back would show which rows have it set: no list of them.
		items: hidden ? off("OPERAND_HIDDEN") : ON,
		...(value === undefined ? {} : { value }),
		...(own ? { stored: storedOf(def) } : {}),
		...(nonNull && value !== undefined ? { ranked: true as const } : {}),
		...(def.kind === "percentile" ? { percentile: def.p } : {}),
	};
}

/** How a measure's own column is stored: its scale, when it keeps money in minor units. */
const storedOf = (def: Line["def"]) =>
	"numeric" in def && def.numeric !== undefined ? { numeric: def.numeric } : {};
