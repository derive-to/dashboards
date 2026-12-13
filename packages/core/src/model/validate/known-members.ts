import type { NumberFormat } from "../hints";
import type { DimensionDef, MeasureDef, Numeric, TimeStorage } from "../types";
import { byKey, byKind, fields, orWord } from "./fields";
import { expr, fieldsOf, filter } from "./known-nested";

// The fields of a measure and of a dimension, by kind.

type Measure<K extends MeasureDef["kind"]> = Extract<MeasureDef, { kind: K }>;
type Dimension<K extends DimensionDef["kind"]> = Extract<DimensionDef, { kind: K }>;
type Stored<K extends string> = Extract<TimeStorage, Record<K, unknown>>[K];

const META = ["label", "description", "aliases", "sensitive", "hidden", "params"] as const;
// A measure says which way is better; a dimension does not, so its fields stay `META`.
const MEASURE_META = [...META, "better", "drill", "quantity"] as const;
const HINTS = ["drill", "format", "buckets", "tones", "total"] as const;
const OVER = ["of", "where", "format", "partitionBy"] as const;

const NUMERIC = fields(
	"an exact number",
	fieldsOf<Exclude<Numeric, "float">>()(["scale", "stored"]),
);
const QUANTITY = fields(
	"a quantity",
	fieldsOf<NonNullable<MeasureDef["quantity"]>>()(["label", "statistic"]),
);
const measureMeta = { quantity: QUANTITY };
const over = { of: orWord(expr), where: filter, numeric: orWord(NUMERIC), ...measureMeta };
const SUMMED = fields(
	"a sum, min or max measure",
	fieldsOf<Measure<"sum" | "min" | "max">>()([
		"kind",
		"merge",
		"numeric",
		"unit",
		...OVER,
		...MEASURE_META,
	]),
	over,
);
export const MEASURE = byKind("a measure", {
	count: fields(
		"a count measure",
		fieldsOf<Measure<"count">>()(["kind", "merge", "distinct", "where", ...MEASURE_META]),
		{ where: filter, ...measureMeta },
	),
	sum: SUMMED,
	min: SUMMED,
	max: SUMMED,
	avg: fields(
		"an avg measure",
		fieldsOf<Measure<"avg">>()(["kind", "merge", "numeric", "unit", ...OVER, ...MEASURE_META]),
		over,
	),
	percentile: fields(
		"a percentile measure",
		fieldsOf<Measure<"percentile">>()(["kind", "merge", "p", "unit", ...OVER, ...MEASURE_META]),
		over,
	),
	ratio: fields(
		"a ratio measure",
		fieldsOf<Measure<"ratio">>()([
			"kind",
			"merge",
			"numerator",
			"denominator",
			"format",
			...MEASURE_META,
		]),
		measureMeta,
	),
});

const STORAGE = byKey(
	"a time storage",
	{
		timestamp: fields("a time storage", ["timestamp"], {
			timestamp: fields(
				"a timestamp storage",
				fieldsOf<Stored<"timestamp">>()(["zone", "ambiguous", "nonexistent"]),
			),
		}),
		iso_utc_fixed: fields("a time storage", ["iso_utc_fixed"], {
			iso_utc_fixed: fields(
				"an iso_utc_fixed storage",
				fieldsOf<Stored<"iso_utc_fixed">>()(["constraint", "fractionDigits"]),
			),
		}),
	},
	() => [],
);
const hints = { format: fields("a number format", fieldsOf<NumberFormat>()(["unit", "minor"])) };
export const DIMENSION = byKind("a dimension", {
	string: fields(
		"a string dimension",
		fieldsOf<Dimension<"string">>()([
			"kind",
			"column",
			"values",
			"search",
			"collation",
			"shownAs",
			...HINTS,
			...META,
		]),
		hints,
	),
	number: fields(
		"a number dimension",
		fieldsOf<Dimension<"number">>()(["kind", "column", "storage", ...HINTS, ...META]),
		hints,
	),
	boolean: fields(
		"a boolean dimension",
		fieldsOf<Dimension<"boolean">>()(["kind", "column", ...HINTS, ...META]),
		hints,
	),
	time: fields(
		"a time dimension",
		fieldsOf<Dimension<"time">>()(["kind", "column", "storage", ...HINTS, ...META]),
		{ ...hints, storage: orWord(STORAGE) },
	),
	ref: fields(
		"a ref dimension",
		fieldsOf<Dimension<"ref">>()(["kind", "join", "label", ...HINTS, ...META]),
		hints,
	),
	bucket: fields(
		"a bucket dimension",
		fieldsOf<Dimension<"bucket">>()(["kind", "of", "edges", "labels", ...HINTS, ...META]),
		hints,
	),
	expr: fields(
		"an expr dimension",
		fieldsOf<Dimension<"expr">>()(["kind", "expr", "type", ...HINTS, ...META]),
		{ ...hints, expr },
	),
});
