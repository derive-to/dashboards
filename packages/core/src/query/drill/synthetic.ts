import { storedExact } from "../../exact/stored";
import { formatExact } from "../../exact/text";
import { parseMemberId } from "../../model/member";
import type { DimensionDef, MeasureDef, Model, Numeric, SourceDef } from "../../model/types";
import { memberLabel } from "../../result/columns";
import type { Cell } from "../types";
import { operandColumn } from "./operand";
import { branch, FALSE, numeratorExpr, TRUE } from "./synthetic-expr";

// A drill reads a few fields a model need not declare: the rows of any source counted, a
// measure's own column per row (a sum's, an average's), a distinct count's values, whether a
// row is in a ratio's numerator, and a number's declared buckets. They are added to the model
// a drill reads, under names that start `dd_`, each built from what the model already says, so
// nothing is read that the model does not already read.

/** The row count every source has in a drill. */
export const ROW_COUNT = "dd_rows";
export const valueName = (measure: string) => `dd_value_${measure}`;
const distinctName = (measure: string) => `dd_distinct_${measure}`;
/** A one-column key as a field, hidden: a drill looks a linked row up by it. */
export const KEY_FIELD = "dd_key";

export const flagName = (measure: string) => `dd_flag_${measure}`;
export const setName = (measure: string) => `dd_set_${measure}`;
/** A sum's least row value: a share of it is only a share when no row is negative. */
export const minName = (measure: string) => `dd_min_${measure}`;
const bucketName = (dimension: string) => `dd_bucket_${dimension}`;

/** A column no sensitive or hidden field reads, so showing it row by row shows nothing kept back. */
export function openColumn(def: SourceDef, column: string): boolean {
	return !Object.values(def.dimensions).some(
		(d) => "column" in d && d.column === column && (d.sensitive === true || d.hidden === true),
	);
}

/** A column's values as text, exactly as stored: a drill's own field, never offered. */
const textField = (column: string): DimensionDef => ({
	kind: "string",
	column,
	collation: "binary",
	hidden: true,
});

/** A source's one-column key as a hidden text field, so a linked row can be looked up by its key. */
const keyField = (def: SourceDef): [string, DimensionDef][] => {
	const [column, ...more] = def.key;
	return column === undefined || more.length > 0 ? [] : [[KEY_FIELD, textField(column)]];
};

/** The labels of a number's buckets from its edges: "< 10", "10 to 100", "100 or more". */
const bucketLabels = (edges: readonly number[]) => [
	`< ${String(edges[0])}`,
	...edges.slice(1).map((e, i) => `${String(edges[i])} to ${String(e)}`),
	`${String(edges.at(-1))} or more`,
];

/** "This column is set", true or false: a predicate, never a value, so it may read any column. */
const setField = (column: string): DimensionDef => ({
	kind: "expr",
	expr: branch({ left: { col: column }, op: "set", values: [] }, TRUE, FALSE),
	type: "boolean",
	hidden: true,
});

/** A row's own value of a measure, where the source's rows carry it and no kept-back field reads it. */
const valueFields = (
	def: SourceDef,
	name: string,
	of: string | undefined,
): [string, DimensionDef][] =>
	of === undefined || def.records?.values === false || !openColumn(def, of)
		? []
		: [[valueName(name), textField(of)]];

/**
 * The fields one measure adds: whether its column is set (for its population, whoever asks),
 * its column per row and its distinct values (only when no kept-back field reads the column),
 * and its numerator flag.
 */
function measureFields(
	def: SourceDef,
	source: string,
	name: string,
	m: MeasureDef,
): [string, DimensionDef][] {
	const operand = operandColumn(m);
	const of = "of" in m && typeof m.of === "string" ? m.of : undefined;
	const distinct = m.kind === "count" ? m.distinct : undefined;
	const expr = m.kind === "ratio" ? numeratorExpr(def, source, m.numerator) : undefined;
	const field = (on: boolean, entry: [string, DimensionDef]) => (on ? [entry] : []);
	return [
		...(operand === undefined
			? []
			: [[setName(name), setField(operand)] as [string, DimensionDef]]),
		...valueFields(def, name, of),
		...(distinct === undefined
			? []
			: field(openColumn(def, distinct), [distinctName(name), textField(distinct)])),
		...(expr === undefined
			? []
			: [
					[flagName(name), { kind: "expr", expr, type: "boolean", hidden: true }] as [
						string,
						DimensionDef,
					],
				]),
	];
}

/** A number's declared buckets as a bucket field, offered in Breakdown in its place. */
function bucketFields(def: SourceDef): [string, DimensionDef][] {
	return Object.entries(def.dimensions).flatMap(([name, d]): [string, DimensionDef][] =>
		d.kind === "number" &&
		d.buckets !== undefined &&
		d.buckets.length > 0 &&
		d.sensitive !== true &&
		d.hidden !== true &&
		d.drill !== false
			? [
					[
						bucketName(name),
						{
							kind: "bucket",
							of: d.column,
							edges: d.buckets,
							labels: bucketLabels(d.buckets),
							label: memberLabel(name, d.label),
						},
					],
				]
			: [],
	);
}

/** One source with a drill's own fields; a name the source already has is left as it is. */
function drillSource(source: string, def: SourceDef): SourceDef {
	const fields = [
		...Object.entries(def.measures).flatMap(([n, m]) => measureFields(def, source, n, m)),
		...bucketFields(def),
		...keyField(def),
	].filter(([n]) => def.dimensions[n] === undefined);
	const rows =
		def.measures[ROW_COUNT] === undefined
			? { [ROW_COUNT]: { kind: "count" as const, merge: "sum" as const } }
			: {};
	const least = Object.entries(def.measures).flatMap(([n, m]): [string, MeasureDef][] =>
		m.kind === "sum" && typeof m.of === "string" && def.measures[minName(n)] === undefined
			? [[minName(n), { kind: "min", of: m.of, numeric: m.numeric, merge: "min", hidden: true }]]
			: [],
	);
	return {
		...def,
		measures: { ...def.measures, ...rows, ...Object.fromEntries(least) },
		dimensions: { ...def.dimensions, ...Object.fromEntries(fields) },
	};
}

/** The model a drill reads: each source with its drill's own fields (`dd_...`). */
export function drillModel(model: Model): Model {
	return {
		...model,
		sources: Object.fromEntries(
			Object.entries(model.sources).map(([n, s]) => [n, drillSource(n, s)]),
		),
	};
}

/**
 * A measure's own column, read as text by a drill's field, as the measure's values read: an
 * exact number at its scale (minor units moved to it, decimal text padded to it), a float as a
 * number. Text that is not an exact value of the column stays as it came.
 */
export function storedCell(numeric: Numeric | undefined, value: Cell): Cell {
	if (typeof value === "object") return value;
	const cell = typeof value === "number" && Number.isSafeInteger(value) ? String(value) : value;
	if (numeric === undefined || numeric === "float")
		return typeof cell === "string" && cell !== "" && Number.isFinite(Number(cell))
			? Number(cell)
			: cell;
	const exact = storedExact(cell, numeric.stored, numeric.scale);
	return exact === null ? cell : { t: "decimal", v: formatExact(exact, numeric.scale) };
}

/** A true-or-false field as read back: a boolean, whatever text the store wrote it as. */
export function flagCell(cell: Cell): Cell {
	if (cell === "true" || cell === "t") return true;
	return cell === "false" || cell === "f" ? false : cell;
}

/** A drill's own field's prefix, and whether the rest of its name is a measure's or a dimension's. */
const OWN: readonly (readonly [string, "measure" | "dimension"])[] = Object.freeze([
	["dd_value_", "measure"],
	["dd_distinct_", "measure"],
	["dd_flag_", "measure"],
	["dd_set_", "measure"],
	["dd_min_", "measure"],
	["dd_bucket_", "dimension"],
]);

/**
 * The member of the host's model a drill's own field stands for, so an access check asks the
 * host about a member it knows: a measure's field is that measure, a bucket its number field,
 * the row count none (the source's own check covers it). Any other member is itself.
 */
export function drillOwner(id: string): string | undefined {
	const ref = parseMemberId(id);
	if (ref === undefined || !ref.name.startsWith("dd_")) return id;
	if (ref.name === ROW_COUNT) return undefined;
	const own = OWN.find(([prefix]) => ref.name.startsWith(prefix));
	if (own === undefined) return id;
	const name = ref.name.slice(own[0].length);
	return ref.join === undefined ? `${ref.source}.${name}` : `${ref.source}.${ref.join}.${name}`;
}
