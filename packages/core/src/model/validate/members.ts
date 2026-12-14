import { isZone } from "../../time/temporal";
import type { Issue } from "../../types/primitives";
import type { DimensionDef, Expr, MeasureDef, Model, Numeric, SourceDef } from "../types";
import { exprIssues, linearTerms } from "./expr";
import { modelFilterIssues } from "./filter";
import { issue, type Path, when } from "./issues";

/** The most terms an exact measure may sum; the exact-sum bound depends on it. */
export const MAX_EXACT_TERMS = 16;
/** Every coefficient is below this; the exact-sum bound depends on it. */
export const MAX_COEFFICIENT = 2 ** 31;

function ascending(values: readonly number[]): boolean {
	return values.every((value, i) => i === 0 || value > (values[i - 1] ?? Number.NaN));
}

type Ref = Extract<DimensionDef, { kind: "ref" }>;
type Bucket = Extract<DimensionDef, { kind: "bucket" }>;

function refIssues(source: SourceDef, dim: Ref, path: Path): Issue[] {
	const join = source.joins?.[dim.join];
	if (!join) return [issue("REF_JOIN_UNKNOWN", path, `There is no join named "${dim.join}".`)];
	const toMany = join.relationship === "one_to_many";
	return when(toMany, "REF_JOIN_TO_MANY", path, `"${dim.join}" reaches many rows.`);
}

function bucketIssues(dim: Bucket, path: Path): Issue[] {
	const buckets = dim.edges.length + 1;
	return [
		...when(
			dim.edges.length === 0 || !ascending(dim.edges),
			"BUCKET_EDGES",
			[...path, "edges"],
			"Bucket edges must be a non-empty ascending list.",
		),
		...when(
			dim.labels.length !== buckets,
			"BUCKET_LABELS",
			[...path, "labels"],
			`${dim.edges.length} edges make ${buckets} buckets, so ${buckets} labels are needed.`,
		),
	];
}

function collationIssues(collation: unknown, path: Path): Issue[] {
	const ok = collation === "binary" || collation === "ci";
	return when(!ok, "COLLATION_MISSING", path, 'A string dimension must declare "binary" or "ci".');
}

/** The dimension a `shownAs` names: the source's own, or one through a join that reaches one row. */
function shownTarget(model: Model, source: SourceDef, shownAs: string): DimensionDef | undefined {
	const dot = shownAs.indexOf(".");
	if (dot === -1) return source.dimensions[shownAs];
	const join = source.joins?.[shownAs.slice(0, dot)];
	if (join === undefined || join.relationship === "one_to_many") return undefined;
	return model.sources[join.to]?.dimensions[shownAs.slice(dot + 1)];
}

/**
 * `shownAs` names another string dimension that is not shown as another itself: of the source,
 * or one join away ("plan.name") through a join that reaches one row, for names kept in a table
 * of their own.
 */
function shownAsIssues(
	model: Model,
	source: SourceDef,
	shownAs: string | undefined,
	path: Path,
): Issue[] {
	if (shownAs === undefined) return [];
	const named = shownTarget(model, source, shownAs);
	const ok = named?.kind === "string" && named.shownAs === undefined;
	return when(
		!ok,
		"SHOWN_AS_UNKNOWN",
		path,
		`"${shownAs}" is not a string dimension shown as itself, of this source or one join away. Name one of its string dimensions that has no shownAs of its own, or "join.dimension" through a join that reaches one row.`,
	);
}

function timeIssues(dim: Extract<DimensionDef, { kind: "time" }>, path: Path): Issue[] {
	const storage = dim.storage;
	if (typeof storage !== "object" || !("timestamp" in storage)) return [];
	const zone = storage.timestamp.zone;
	return when(
		!isZone(zone),
		"ZONE_UNKNOWN",
		[...path, "storage", "timestamp", "zone"],
		`"${zone}" is not a known time zone.`,
	);
}

export function dimensionIssues(
	model: Model,
	source: SourceDef,
	dim: DimensionDef,
	path: Path,
): Issue[] {
	switch (dim.kind) {
		case "string":
			return [
				...collationIssues(dim.collation, [...path, "collation"]),
				...shownAsIssues(model, source, dim.shownAs, [...path, "shownAs"]),
				...when(
					dim.shownAs !== undefined && Array.isArray(dim.values),
					"SHOWN_AS_VALUES",
					[...path, "values"],
					"A dimension shown as another lists its values from the data: leave out its own values list.",
				),
			];
		case "ref":
			return refIssues(source, dim, [...path, "join"]);
		case "bucket":
			return bucketIssues(dim, path);
		case "expr":
			return exprIssues(source, dim.expr, [...path, "expr"]);
		case "time":
			return timeIssues(dim, path);
		case "number":
		case "boolean":
			return [];
	}
}

type Ratio = Extract<MeasureDef, { kind: "ratio" }>;

function ratioIssues(source: SourceDef, measure: Ratio, path: Path): Issue[] {
	const sides = ["numerator", "denominator"] as const;
	return [
		...sides.flatMap((side) => {
			const operand = source.measures[measure[side]];
			const at = [...path, side];
			if (!operand) {
				return [
					issue("RATIO_OPERAND_UNKNOWN", at, `There is no measure named "${measure[side]}".`),
				];
			}
			const nested = operand.kind === "ratio";
			return when(nested, "RATIO_OF_RATIO", at, "A ratio's operands must be plain aggregates.");
		}),
		...when(
			measure.merge !== "none",
			"RATIO_MERGE",
			[...path, "merge"],
			'A ratio cannot be merged from parts; its merge must be "none".',
		),
	];
}

/** An exact expression is c1*x1 + c2*x2 + ..., short, with small whole-number factors. */
function exactExprIssues(kind: "sum" | "min" | "max" | "avg", of: Expr, path: Path): Issue[] {
	if (kind === "min" || kind === "max") {
		return [issue("EXACT_MIN_MAX_EXPR", path, "An exact min or max takes one column.")];
	}
	const terms = linearTerms(of);
	if (terms === undefined) {
		return [
			issue(
				"EXACT_EXPR_NOT_LINEAR",
				path,
				'An exact measure takes a column, a sum or difference of columns, or a column times a whole number. Declare it "float" for anything else.',
			),
		];
	}
	return [
		...when(
			terms.length > MAX_EXACT_TERMS,
			"EXACT_EXPR_TERMS",
			path,
			`An exact expression may have at most ${MAX_EXACT_TERMS} terms.`,
		),
		...when(
			terms.some((t) => Math.abs(t.coefficient) >= MAX_COEFFICIENT),
			"EXACT_EXPR_COEFFICIENT",
			path,
			"A whole-number factor in an exact expression must be below 2^31 in size.",
		),
	];
}

function numericIssues(numeric: Numeric, path: Path): Issue[] {
	if (numeric === "float") return [];
	const ok = Number.isInteger(numeric.scale) && numeric.scale >= 0 && numeric.scale <= 38;
	return when(
		!ok,
		"NUMERIC_SCALE",
		[...path, "scale"],
		"The scale must be a whole number, 0 to 38.",
	);
}

type Aggregate = Exclude<MeasureDef, { kind: "ratio" | "count" }>;

/**
 * A snapshot measure (`partitionBy`) is refused until the engines compute its meaning, the last
 * value per partition in a bucket: accepting it now would answer an ordinary aggregate where the
 * model's author asked for a snapshot.
 */
function partitionIssues(_source: SourceDef, measure: Aggregate, path: Path): Issue[] {
	return when(
		measure.partitionBy !== undefined,
		"PARTITION_UNSUPPORTED",
		path,
		"Snapshot measures (partitionBy) are not computed yet: remove it, or model the snapshot as a source of last rows.",
	);
}

function percentileIssues(measure: Aggregate, path: Path): Issue[] {
	const bad = measure.kind === "percentile" && measure.merge !== "none";
	const message = 'A percentile cannot be merged from parts; its merge must be "none".';
	return when(bad, "PERCENTILE_MERGE", [...path, "merge"], message);
}

type Mergeable = Exclude<MeasureDef, { kind: "ratio" | "percentile" }>;

/**
 * What each kind is called, and the merge its values over parts combine into the whole by:
 * counts and sums add up, a least or greatest value is the least or greatest of the parts'.
 * An average and a distinct count have none: neither can be made from its parts' values.
 */
const MERGED: Record<
	Mergeable["kind"] | "distinct",
	readonly [name: string, by?: "sum" | "min" | "max"]
> = {
	count: ["A count", "sum"],
	distinct: ["A distinct count"],
	sum: ["A sum", "sum"],
	min: ["A min", "min"],
	max: ["A max", "max"],
	avg: ["An average"],
};

/**
 * A merge says how a measure's parts combine, and an answer's column tells a chart from it
 * whether to add them up. So it must be true of the kind: "none", or the kind's own.
 */
function mergeIssues(measure: Mergeable, path: Path): Issue[] {
	const distinct = measure.kind === "count" && measure.distinct !== undefined;
	const [name, by] = MERGED[distinct ? "distinct" : measure.kind];
	const message =
		by === undefined
			? `${name} cannot be merged from parts; its merge must be "none".`
			: `${name} is merged by "${by}"; its merge must be "${by}" or "none".`;
	const bad = measure.merge !== "none" && measure.merge !== by;
	return when(bad, "MEASURE_MERGE", [...path, "merge"], message);
}

/** The checks that apply only to a measure with an exact or float number type. */
function numberIssues(measure: Aggregate, path: Path): Issue[] {
	if (measure.kind === "percentile") return [];
	const exactExpr = measure.numeric !== "float" && typeof measure.of !== "string";
	return [
		...numericIssues(measure.numeric, [...path, "numeric"]),
		...(exactExpr && typeof measure.of !== "string"
			? exactExprIssues(measure.kind, measure.of, [...path, "of"])
			: []),
	];
}

function aggregateIssues(source: SourceDef, measure: Aggregate, path: Path): Issue[] {
	const format: unknown = measure.format;
	return [
		...when(
			format === "fixed" &&
				(measure.kind === "percentile" || measure.kind === "avg" || measure.numeric === "float"),
			"HINT_INVALID",
			[...path, "format"],
			"A fixed format takes a sum, minimum or maximum of an exact column.",
		),
		...partitionIssues(source, measure, [...path, "partitionBy"]),
		...(typeof measure.of === "string" ? [] : exprIssues(source, measure.of, [...path, "of"])),
		...percentileIssues(measure, path),
		...numberIssues(measure, path),
	];
}

export function measureIssues(
	model: Model,
	sourceName: string,
	measure: MeasureDef,
	path: Path,
): Issue[] {
	const source = model.sources[sourceName];
	if (!source) return [];
	if (measure.kind === "ratio") return ratioIssues(source, measure, path);
	const where = measure.where
		? modelFilterIssues(model, sourceName, measure.where, [...path, "where"])
		: [];
	if (measure.kind === "count") return [...where, ...mergeIssues(measure, path)];
	const merge = measure.kind === "percentile" ? [] : mergeIssues(measure, path);
	return [...where, ...aggregateIssues(source, measure, path), ...merge];
}
