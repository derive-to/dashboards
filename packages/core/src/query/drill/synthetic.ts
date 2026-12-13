import { storedExact } from "../../exact/stored";
import { formatExact } from "../../exact/text";
import {
	DRILL_FIELD_PREFIX,
	isDrillField,
	memberIdOf,
	ownEntry,
	parseMemberId,
	sourceOf,
} from "../../model/member";
import { type Sensitivity, sensitivityOf } from "../../model/sensitive";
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
//
// Each shows only what a member the model declares already shows, and that member answers for
// the field (`drillOwner`): a viewer reads a drill's field exactly when they may read its owner,
// so the host is never asked about a name the host did not write.
//
// - `dd_rows`: how many rows. No owner: reading the source is enough.
// - `dd_value_<measure>`: the measure's column, row by row. Owner: the measure. A sum, an
//   average, a min, a max and a percentile show their column's values already.
// - `dd_min_<measure>`: a sum's least row value. Owner: the measure.
// - `dd_set_<measure>`: whether the measure's column is set. Owner: the measure, whose value
//   already counts only those rows.
// - `dd_flag_<ratio>`: whether a row is in the numerator. Owner: the ratio, whose numerator's
//   own rows say the same.
// - `dd_bucket_<dimension>`: a number's bands. Owner: the number dimension.
// - `dd_distinct_<measure>`: the column's values. Owner: a dimension the model declares on that
//   column. A count of different values shows none of them, so without such a dimension there
//   is no field, and nobody lists them.
// - `dd_key`: a one-column key, to look a linked row up. No owner: the caller has checked the
//   source, its records, and that its key is carried.

/** The row count every source has in a drill. */
export const ROW_COUNT = `${DRILL_FIELD_PREFIX}rows`;
const VALUE = `${DRILL_FIELD_PREFIX}value_`;
const DISTINCT = `${DRILL_FIELD_PREFIX}distinct_`;
const FLAG = `${DRILL_FIELD_PREFIX}flag_`;
const SET = `${DRILL_FIELD_PREFIX}set_`;
const MIN = `${DRILL_FIELD_PREFIX}min_`;
const BUCKET = `${DRILL_FIELD_PREFIX}bucket_`;
export const valueName = (measure: string) => `${VALUE}${measure}`;
const distinctName = (measure: string) => `${DISTINCT}${measure}`;
/** A one-column key as a field, hidden: a drill looks a linked row up by it. */
export const KEY_FIELD = `${DRILL_FIELD_PREFIX}key`;

export const flagName = (measure: string) => `${FLAG}${measure}`;
export const setName = (measure: string) => `${SET}${measure}`;
/** A sum's least row value: a share of it is only a share when no row is negative. */
export const minName = (measure: string) => `${MIN}${measure}`;
const bucketName = (dimension: string) => `${BUCKET}${dimension}`;

/** Whether a field's name is a drill's own list of a distinct count's values. */
export const isDistinctField = (name: string): boolean => name.startsWith(DISTINCT);

/** One source of the model, by name: what a drill's fields are built from. */
type Of = { sensitivity: Sensitivity; source: string; def: SourceDef };

/**
 * The dimension that answers for a distinct count's values: the first the model declares on
 * that very column and does not hide. A count of different values shows none of them, so only a
 * field that already shows the column can stand for listing them; none when the model has none.
 */
export function distinctOwner(def: SourceDef, column: string): string | undefined {
	return Object.entries(def.dimensions).find(
		([name, d]) => !isDrillField(name) && "column" in d && d.column === column && d.hidden !== true,
	)?.[0];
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
const valueFields = (at: Of, name: string, of: string | undefined): [string, DimensionDef][] =>
	of === undefined || at.def.records?.values === false || at.sensitivity.keptBack(at.source, of)
		? []
		: [[valueName(name), textField(of)]];

/**
 * A distinct count's values as a field, only when a dimension the model declares already shows
 * that column to whoever may read it (`distinctOwner`) and no kept-back field reads it.
 */
const distinctFields = (
	at: Of,
	name: string,
	distinct: string | undefined,
): [string, DimensionDef][] =>
	distinct === undefined ||
	at.sensitivity.keptBack(at.source, distinct) ||
	distinctOwner(at.def, distinct) === undefined
		? []
		: [[distinctName(name), textField(distinct)]];

/**
 * The fields one measure adds: whether its column is set (for its population, whoever asks),
 * its column per row and its distinct values (only when no kept-back field reads the column,
 * and the values only where a declared dimension shows them), and its numerator flag.
 */
function measureFields(at: Of, name: string, m: MeasureDef): [string, DimensionDef][] {
	const operand = operandColumn(m);
	const of = "of" in m && typeof m.of === "string" ? m.of : undefined;
	const distinct = m.kind === "count" ? m.distinct : undefined;
	const expr = m.kind === "ratio" ? numeratorExpr(at.def, at.source, m.numerator) : undefined;
	return [
		...(operand === undefined
			? []
			: [[setName(name), setField(operand)] as [string, DimensionDef]]),
		...valueFields(at, name, of),
		...distinctFields(at, name, distinct),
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
function bucketFields(at: Of): [string, DimensionDef][] {
	return Object.entries(at.def.dimensions).flatMap(([name, d]): [string, DimensionDef][] =>
		d.kind === "number" &&
		d.buckets !== undefined &&
		d.buckets.length > 0 &&
		d.hidden !== true &&
		d.drill !== false &&
		at.sensitivity.owners(memberIdOf(at.source, name)).length === 0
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

/** One source with a drill's own fields. */
function drillSource(at: Of): SourceDef {
	const { def } = at;
	const fields = [
		...Object.entries(def.measures).flatMap(([n, m]) => measureFields(at, n, m)),
		...bucketFields(at),
		...keyField(def),
	];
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
	const sensitivity = sensitivityOf(model);
	return {
		...model,
		sources: Object.fromEntries(
			Object.entries(model.sources).map(([source, def]) => [
				source,
				drillSource({ sensitivity, source, def }),
			]),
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

/** The start of each of a drill's own fields that stands for a measure of its source. */
const OF_MEASURE: readonly string[] = Object.freeze([VALUE, FLAG, SET, MIN]);

/** The source a member id is a member of: its own, or the one its join reaches. */
function ownerSource(model: Model, ref: { source: string; join?: string }): string | undefined {
	if (ref.join === undefined) return ref.source;
	const source = sourceOf(model, ref.source);
	return (ownEntry(source?.joins, ref.join) ?? ownEntry(source?.paths, ref.join))?.to;
}

/** The dimension that answers for a distinct count's values field, by the measure's name. */
function distinctOwnerOf(model: Model, source: string, measure: string): string | undefined {
	const def = sourceOf(model, source);
	const counted = ownEntry(def?.measures, measure);
	const column = counted?.kind === "count" ? counted.distinct : undefined;
	return def === undefined || column === undefined ? undefined : distinctOwner(def, column);
}

/** The name of the member a drill's own field stands for, on its source; none for one that needs no owner. */
function ownerName(model: Model, source: string, field: string): string | undefined {
	if (field === ROW_COUNT || field === KEY_FIELD) return undefined;
	if (field.startsWith(BUCKET)) return field.slice(BUCKET.length);
	if (field.startsWith(DISTINCT))
		return distinctOwnerOf(model, source, field.slice(DISTINCT.length));
	const prefix = OF_MEASURE.find((start) => field.startsWith(start));
	return prefix === undefined ? field : field.slice(prefix.length);
}

/**
 * The member of the host's model that answers for a member id, as a grant names it
 * (`source.name`, on the source the member is of): a member the host declared is itself, also
 * when reached through a join; a field a drill adds stands for the declared member that already
 * shows what it shows (the list at the top of this file). None for a field that needs no owner
 * (the row count, the key lookup). An access check asks about this id, so the host is only ever
 * asked about members it wrote.
 */
export function drillOwner(model: Model, id: string): string | undefined {
	const ref = parseMemberId(id);
	if (ref === undefined) return id;
	const source = ownerSource(model, ref);
	// A join the model does not have names no member: the id stays as it is, and is refused as it is.
	if (source === undefined) return id;
	if (!isDrillField(ref.name)) return memberIdOf(source, ref.name);
	const name = ownerName(model, source, ref.name);
	return name === undefined ? undefined : memberIdOf(source, name);
}
