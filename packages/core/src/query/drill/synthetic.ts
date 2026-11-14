import type {
	DimensionDef,
	Expr,
	ExprCondition,
	MeasureDef,
	Model,
	Numeric,
	SourceDef,
} from "../../model/types";
import { memberLabel } from "../../result/columns";
import type { WireFilter } from "../filter";
import type { Cell } from "../types";

// A drill reads a few fields a model need not declare: the rows of any source counted, a
// measure's own column per row (a sum's, an average's), a distinct count's values, whether a
// row is in a ratio's numerator, and a number's declared buckets. They are added to the model
// a drill reads, under names that start `dd_`, each built from what the model already says, so
// nothing is read that the model does not already read.

/** The row count every source has in a drill. */
export const ROW_COUNT = "dd_rows";
export const valueName = (measure: string) => `dd_value_${measure}`;
export const distinctName = (measure: string) => `dd_distinct_${measure}`;
export const flagName = (measure: string) => `dd_flag_${measure}`;
const bucketName = (dimension: string) => `dd_bucket_${dimension}`;

/** A column no sensitive or hidden field reads, so showing it row by row shows nothing kept back. */
function openColumn(def: SourceDef, column: string): boolean {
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

/** An own dimension's column, to test it in an expression. */
function leafExpr(def: SourceDef, source: string, f: WireFilter): Expr | undefined {
	if (!("member" in f) || !("values" in f)) return undefined;
	const name = f.member.startsWith(`${source}.`) ? f.member.slice(source.length + 1) : "";
	const dim = def.dimensions[name];
	return dim !== undefined && "column" in dim && dim.kind !== "time"
		? { col: dim.column }
		: undefined;
}

const TRUE: Expr = { lit: true };
const FALSE: Expr = { lit: false };

/** `case when <test> then <yes> else <no> end`. */
/* oxlint-disable unicorn/no-thenable -- the model's case branch names its result "then" */
const branch = (when: ExprCondition, yes: Expr, no: Expr): Expr => ({
	// biome-ignore lint/suspicious/noThenProperty: the model's case branch names its result "then"
	case: [{ when, then: yes }],
	else: no,
});
/* oxlint-enable unicorn/no-thenable */

/**
 * A filter as a true-or-false expression, when it is leaves on own fields joined by all, any and
 * not; undefined for anything else (a join, `some`, a viewer value).
 */
function filterExpr(def: SourceDef, source: string, f: WireFilter): Expr | undefined {
	if ("not" in f) {
		const inner = filterExpr(def, source, f.not);
		return inner === undefined ? undefined : branch(isTrue(inner), FALSE, TRUE);
	}
	if ("all" in f) return joined(def, source, f.all, true);
	if ("any" in f) return joined(def, source, f.any, false);
	const left = leafExpr(def, source, f);
	if (left === undefined || !("op" in f) || !("values" in f)) return undefined;
	return branch({ left, op: f.op, values: f.values }, TRUE, FALSE);
}

const isTrue = (left: Expr): ExprCondition => ({ left, op: "equals", values: [true] });

/** Filters joined by all (`all`) or any, as one expression; undefined when one cannot be. */
function joined(
	def: SourceDef,
	source: string,
	list: readonly WireFilter[],
	all: boolean,
): Expr | undefined {
	const parts = list.flatMap((p) => filterExpr(def, source, p) ?? []);
	if (parts.length !== list.length) return;
	return parts.reduceRight<Expr>(
		(rest, part) => branch(isTrue(part), all ? rest : TRUE, all ? FALSE : rest),
		all ? TRUE : FALSE,
	);
}

/** The labels of a number's buckets from its edges: "< 10", "10 to 100", "100 or more". */
const bucketLabels = (edges: readonly number[]) => [
	`< ${String(edges[0])}`,
	...edges.slice(1).map((e, i) => `${String(edges[i])} to ${String(e)}`),
	`${String(edges.at(-1))} or more`,
];

/** The fields one measure adds: its column per row, its distinct values, its numerator flag. */
function measureFields(
	def: SourceDef,
	source: string,
	name: string,
	m: MeasureDef,
): [string, DimensionDef][] {
	const out: [string, DimensionDef][] = [];
	if ("of" in m && typeof m.of === "string" && openColumn(def, m.of))
		out.push([valueName(name), textField(m.of)]);
	if (m.kind === "count" && m.distinct !== undefined && openColumn(def, m.distinct))
		out.push([distinctName(name), textField(m.distinct)]);
	const expr = m.kind === "ratio" ? numeratorExpr(def, source, m.numerator) : undefined;
	if (expr !== undefined)
		out.push([flagName(name), { kind: "expr", expr, type: "boolean", hidden: true }]);
	return out;
}

/** A ratio's numerator's `where`, as a true-or-false expression, when it has one that can be. */
function numeratorExpr(def: SourceDef, source: string, numerator: string): Expr | undefined {
	const top = def.measures[numerator];
	const where = top !== undefined && "where" in top ? top.where : undefined;
	return where === undefined ? undefined : filterExpr(def, source, where);
}

/** A number's declared buckets as a bucket field, offered in Breakdown in its place. */
function bucketFields(def: SourceDef): [string, DimensionDef][] {
	return Object.entries(def.dimensions).flatMap(([name, d]): [string, DimensionDef][] =>
		d.kind === "number" &&
		d.buckets !== undefined &&
		d.buckets.length > 0 &&
		d.sensitive !== true &&
		d.hidden !== true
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
	].filter(([n]) => def.dimensions[n] === undefined);
	const rows =
		def.measures[ROW_COUNT] === undefined
			? { [ROW_COUNT]: { kind: "count" as const, merge: "sum" as const } }
			: {};
	return {
		...def,
		measures: { ...def.measures, ...rows },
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

/** Whole minor units as decimal text: "150" at scale 2 is "1.50", "-5" is "-0.05". */
function fromMinor(text: string, scale: number): string {
	const negative = text.startsWith("-");
	const digits = (negative ? text.slice(1) : text).padStart(scale + 1, "0");
	const whole = digits.slice(0, digits.length - scale);
	const part = scale === 0 ? "" : `.${digits.slice(digits.length - scale)}`;
	return `${negative ? "-" : ""}${whole}${part}`;
}

/**
 * A measure's own column, read as text by a drill's field, as the measure's values read: an
 * exact number from its digits (minor units moved to their scale), a float as a number.
 */
export function storedCell(numeric: Numeric | undefined, value: Cell): Cell {
	const cell = typeof value === "number" && Number.isSafeInteger(value) ? String(value) : value;
	if (typeof cell !== "string" || !/^-?\d+(?:\.\d+)?$/u.test(cell)) return cell;
	if (numeric === undefined || numeric === "float") return Number(cell);
	if (numeric.stored === "decimal") return { t: "decimal", v: cell };
	return cell.includes(".")
		? { t: "decimal", v: cell }
		: { t: "decimal", v: fromMinor(cell, numeric.scale) };
}

/** A true-or-false field as read back: a boolean, whatever text the store wrote it as. */
export function flagCell(cell: Cell): Cell {
	if (cell === "true" || cell === "t") return true;
	return cell === "false" || cell === "f" ? false : cell;
}
