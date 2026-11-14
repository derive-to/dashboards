import { resolveMeasure } from "../../model/member";
import type { MeasureDef, Model, Numeric } from "../../model/types";
import { memberLabel } from "../../result/columns";
import type { CalcAlias, MeasureAlias, WireQuery } from "../types";
import { distinctName, flagName, valueName } from "./synthetic";
import type { Drill, DrillCan, DrillSemantics } from "./types";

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

/** A drill's line as a measure: its entry, its definition and its name; none for a formula. */
export type Line = { entry: WireQuery["measures"][number]; def: MeasureDef; name: string };

export function lineMeasure(model: Model, set: WireQuery, drill: Drill): Line | undefined {
	const line = drillMeasure(set, drill);
	if (line === undefined || line.startsWith("c")) return undefined;
	const entry = set.measures[Number(line.slice(1)) - 1];
	const def = entry === undefined ? undefined : resolveMeasure(model, set.source, entry.measure);
	const name = entry?.measure.slice(set.source.length + 1) ?? "";
	return entry === undefined || def === undefined ? undefined : { entry, def, name };
}

/** The measure whose rows a line reads, with its name: a ratio's are its denominator's. */
export function rowsMeasure(
	model: Model,
	source: string,
	line: Line,
): { def: MeasureDef; name: string } {
	const { def } = line;
	if (def.kind !== "ratio") return line;
	const denominator = model.sources[source]?.measures[def.denominator];
	return denominator === undefined ? line : { def: denominator, name: def.denominator };
}

/** A field of the source by its name, when the model (with a drill's own fields) has it. */
const field = (model: Model, source: string, name: string) =>
	model.sources[source]?.dimensions[name] === undefined ? undefined : `${source}.${name}`;

/**
 * The field a measure adds up or ranks: a number field the model shows on its column, else the
 * drill's own field of that column (`dd_value_...`, exact as stored).
 */
export function valueField(
	model: Model,
	source: string,
	m: { def: MeasureDef; name: string },
): string | undefined {
	const { def } = m;
	if (!("of" in def) || typeof def.of !== "string") return undefined;
	return shownOn(model, source, def.of, true) ?? field(model, source, valueName(m.name));
}

/** A field the model shows on a column (a number one, when asked), never time, sensitive or hidden. */
function shownOn(
	model: Model,
	source: string,
	column: string,
	numberOnly: boolean,
): string | undefined {
	const dims = model.sources[source]?.dimensions ?? {};
	const shown = Object.entries(dims).find(
		([, d]) =>
			"column" in d &&
			d.column === column &&
			d.kind !== "time" &&
			(!numberOnly || d.kind === "number") &&
			d.sensitive !== true &&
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
	/** When the value is a drill's own field (stored text), how its digits read. */
	stored?: { numeric?: Numeric };
	/** A ratio's numerator: its label, and the field that says a row is in it. */
	numerator?: { label: string; flag?: string };
};

const off = (reason: string): DrillCan => ({ ok: false, reason });
const ON: DrillCan = { ok: true };
const NON_NULL: Readonly<Record<string, true>> = Object.freeze({
	avg: true,
	min: true,
	max: true,
	percentile: true,
});

/** A ratio's semantics: its denominator's rows, each marked when it is also in the numerator. */
function ratioSemantics(model: Model, source: string, line: Line): LineSemantics {
	const { def } = line;
	if (def.kind !== "ratio") return { semantics: "ratio", items: ON };
	const numerator = model.sources[source]?.measures[def.numerator];
	const label = memberLabel(def.numerator, numerator?.label);
	const flag = field(model, source, flagName(line.name));
	return {
		semantics: "ratio",
		items: ON,
		numerator: { label, ...(flag === undefined ? {} : { flag }) },
	};
}

/** What each kind of measure's drill shows (Rules, section 2). */
export function lineSemantics(model: Model, set: WireQuery, drill: Drill): LineSemantics {
	const line = lineMeasure(model, set, drill);
	if (line === undefined)
		return {
			semantics: "expression",
			items: off("A formula is computed from other lines: see Explanation."),
		};
	const { def } = line;
	if ("partitionBy" in def && def.partitionBy !== undefined)
		return { semantics: "rows", items: off("A snapshot measure lists no rows yet.") };
	if (def.kind === "ratio") return ratioSemantics(model, set.source, line);
	if (def.kind === "count" && def.distinct !== undefined)
		return distinctSemantics(model, set.source, line.name, def.distinct);
	return valueSemantics(model, set.source, line);
}

/** A distinct count's semantics: its distinct values, by a field the model shows or its own. */
function distinctSemantics(
	model: Model,
	source: string,
	name: string,
	column: string,
): LineSemantics {
	const value = shownOn(model, source, column, false) ?? field(model, source, distinctName(name));
	return value === undefined
		? { semantics: "distinct", items: off("Its distinct field is not one the model may show.") }
		: { semantics: "distinct", items: ON, value };
}

/** A count's, sum's or ranked measure's semantics: its rows, with the field it reads. */
function valueSemantics(model: Model, source: string, line: Line): LineSemantics {
	const { def } = line;
	const value = valueField(model, source, line);
	const nonNull = Object.hasOwn(NON_NULL, def.kind);
	const own = value?.endsWith(`.${valueName(line.name)}`) === true;
	const numeric = "numeric" in def ? def.numeric : undefined;
	return {
		semantics: nonNull ? "non-null" : "rows",
		items: ON,
		...(value === undefined ? {} : { value }),
		...(own ? { stored: numeric === undefined ? {} : { numeric } } : {}),
		...(nonNull && value !== undefined ? { ranked: true as const } : {}),
	};
}
