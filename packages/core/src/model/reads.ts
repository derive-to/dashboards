import { memberIdOf, ownEntry, sourceOf } from "./member";
import type { DimensionDef, Expr, MeasureDef, MemberMeta, Model } from "./types";

/**
 * Which columns a member reads: the one owner of it. The catalog check asks which columns a
 * source must have, and the sensitive rule (`sensitive.ts`) asks whose values a member can show.
 *
 * A column here is a column of one source, as the model names it. Two things the model cannot
 * say are not followed: what a source's own `sql` computes its columns from, and that two
 * sources read one physical table. And the model's own structure is not a read: a filter it
 * fixes (a source's or a measure's `where`, a segment, a row policy) and the columns a join
 * matches rows by test a column the same way for everyone, and never return its values.
 */

/** One column of one source. */
export type ColumnAt = { source: string; column: string };

/** Every column an expression names itself. */
function exprColumns(expr: Expr): string[] {
	if ("col" in expr) return [expr.col];
	if ("args" in expr) return expr.args.flatMap(exprColumns);
	if ("case" in expr)
		return [
			...expr.case.flatMap((b) => [...exprColumns(b.when.left), ...exprColumns(b.then)]),
			...(expr.else === undefined ? [] : exprColumns(expr.else)),
		];
	return [];
}

/** Every dimension an expression names: a date part's, and both ends of an elapsed time. */
function exprDimensions(expr: Expr): string[] {
	if ("datePart" in expr) return [expr.of];
	if ("elapsed" in expr) return [expr.elapsed.start, expr.elapsed.end];
	if ("args" in expr) return expr.args.flatMap(exprDimensions);
	if ("case" in expr)
		return [
			...expr.case.flatMap((b) => [...exprDimensions(b.when.left), ...exprDimensions(b.then)]),
			...(expr.else === undefined ? [] : exprDimensions(expr.else)),
		];
	return [];
}

/** The columns a dimension reads on its own source. A `ref` reads its join's target instead. */
export function dimensionColumns(dim: DimensionDef): string[] {
	if ("column" in dim) return [dim.column];
	if (dim.kind === "bucket") return [dim.of];
	return dim.kind === "expr" ? exprColumns(dim.expr) : [];
}

/** The columns a measure reads on its own source. A ratio reads its parts'. */
export function measureColumns(def: MeasureDef): string[] {
	if (def.kind === "ratio") return [];
	if (def.kind === "count") return def.distinct === undefined ? [] : [def.distinct];
	return typeof def.of === "string" ? [def.of] : exprColumns(def.of);
}

const at = (source: string, columns: readonly string[]): ColumnAt[] =>
	columns.map((column) => ({ source, column }));

/** The columns an expression reads on its source: its own, and those of the dimensions it names. */
function exprReads(model: Model, source: string, expr: Expr): ColumnAt[] {
	const dimensions = sourceOf(model, source)?.dimensions;
	const named = exprDimensions(expr).flatMap((name) => {
		const dim = ownEntry(dimensions, name);
		return dim === undefined ? [] : dimensionColumns(dim);
	});
	return at(source, [...exprColumns(expr), ...named]);
}

/** The dimension a `shownAs` names, with its source: the source's own, or one through a join to one row. */
function shownDimension(
	model: Model,
	source: string,
	shownAs: string,
): { source: string; dim: DimensionDef } | undefined {
	const def = sourceOf(model, source);
	const dot = shownAs.indexOf(".");
	const join = dot === -1 ? undefined : ownEntry(def?.joins, shownAs.slice(0, dot));
	const reached = join === undefined || join.relationship === "one_to_many" ? undefined : join.to;
	const from = dot === -1 ? source : reached;
	const dim =
		from === undefined
			? undefined
			: ownEntry(sourceOf(model, from)?.dimensions, shownAs.slice(dot + 1));
	return from === undefined || dim === undefined ? undefined : { source: from, dim };
}

/** What a dimension reads besides its own columns: a ref's label, and the names it is shown as. */
function reachedByDimension(model: Model, source: string, dim: DimensionDef): ColumnAt[] {
	if (dim.kind === "ref") {
		const join = ownEntry(sourceOf(model, source)?.joins, dim.join);
		return join === undefined ? [] : [{ source: join.to, column: dim.label }];
	}
	if (dim.kind !== "string" || dim.shownAs === undefined) return [];
	const shown = shownDimension(model, source, dim.shownAs);
	// The names are a dimension's own columns: one shown as another is not itself shown as a third.
	return shown === undefined ? [] : at(shown.source, dimensionColumns(shown.dim));
}

/** The columns of its own source a dimension takes its values from; none for a `ref`. */
function ownReads(model: Model, source: string, dim: DimensionDef): ColumnAt[] {
	return dim.kind === "expr"
		? exprReads(model, source, dim.expr)
		: at(source, dimensionColumns(dim));
}

/**
 * Every column a dimension takes its values from: its column, every column inside its
 * expression (and the columns of the time fields the expression names), a bucket's column, a
 * ref's label on the joined source, and, for a field shown as another, that field's too. A
 * dimension shows what it reads: grouped, listed, filtered or ordered by, its values tell the
 * column's.
 */
export function dimensionReads(model: Model, source: string, dim: DimensionDef): ColumnAt[] {
	return [...ownReads(model, source, dim), ...reachedByDimension(model, source, dim)];
}

/**
 * The columns a mark on a dimension makes sensitive: those of its own source it reads, and for a
 * `ref`, which reads none of its own, the columns of its source its join matches rows by (each
 * row's label follows from them). Never a column of another source: a ref's label and the name a
 * field is shown as stay as open as their own source's model says.
 */
function dimensionMarks(model: Model, source: string, dim: DimensionDef): ColumnAt[] {
	if (dim.kind !== "ref") return ownReads(model, source, dim);
	const join = ownEntry(sourceOf(model, source)?.joins, dim.join);
	return join === undefined
		? []
		: at(
				source,
				join.on.map(([local]) => local),
			);
}

/** A ratio's two parts, as measures of its source: none for a part that is itself a ratio or missing. */
function partsOf(model: Model, source: string, def: MeasureDef): MeasureDef[] {
	if (def.kind !== "ratio") return [];
	const measures = sourceOf(model, source)?.measures;
	return [def.numerator, def.denominator].flatMap((name) => {
		const part = ownEntry(measures, name);
		return part === undefined || part.kind === "ratio" ? [] : [part];
	});
}

/**
 * Every column a measure reads: what it adds up or ranks (`of`, and each column of an
 * expression there), what it counts the different values of (`distinct`), and, for a ratio, what
 * its two parts read.
 */
function measureReads(model: Model, source: string, def: MeasureDef): ColumnAt[] {
	if (def.kind === "ratio")
		return partsOf(model, source, def).flatMap((part) => measureReads(model, source, part));
	if (def.kind === "count") return at(source, measureColumns(def));
	return typeof def.of === "string" ? at(source, [def.of]) : exprReads(model, source, def.of);
}

/**
 * The columns whose values a measure's answer can show: a min and a max return one, and a sum,
 * an average and a percentile of few rows give them away, so each shows what it reads. A count,
 * distinct or not, answers how many and shows none. A ratio shows what its parts show.
 */
function measureShows(model: Model, source: string, def: MeasureDef): ColumnAt[] {
	if (def.kind === "count") return [];
	if (def.kind === "ratio")
		return partsOf(model, source, def).flatMap((part) => measureShows(model, source, part));
	return measureReads(model, source, def);
}

/**
 * A member as the access rules read it: whose it is, what it reads, what its answers can show,
 * and what a mark on it makes sensitive (`marks`: columns of its own source only).
 */
export type MemberReads = {
	source: string;
	name: string;
	id: string;
	meta: MemberMeta;
	reads: readonly ColumnAt[];
	shows: readonly ColumnAt[];
	marks: readonly ColumnAt[];
};

/** Whether two columns are one: the same column of the same source. */
export const sameColumn = (a: ColumnAt, b: ColumnAt): boolean =>
	a.source === b.source && a.column === b.column;

/**
 * Every member of the model, with the columns it reads, the columns its answers can show, and
 * the columns a mark on it makes sensitive. A measure reads only its own source's columns, so a
 * mark on one marks each column it reads (an expression's every column, a ratio's parts').
 */
export function memberReads(model: Model): MemberReads[] {
	return Object.entries(model.sources).flatMap(([source, def]) => [
		...Object.entries(def.dimensions).map(([name, dim]) => {
			const reads = dimensionReads(model, source, dim);
			const marks = dimensionMarks(model, source, dim);
			return { source, name, id: memberIdOf(source, name), meta: dim, reads, shows: reads, marks };
		}),
		...Object.entries(def.measures).map(([name, measure]) => {
			const reads = measureReads(model, source, measure);
			return {
				source,
				name,
				id: memberIdOf(source, name),
				meta: measure,
				reads,
				shows: measureShows(model, source, measure),
				marks: reads,
			};
		}),
	]);
}
