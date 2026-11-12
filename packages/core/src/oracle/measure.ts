import { canonical } from "../document/canonical";
import { parseExact } from "../exact/decimal";
import { sumLinear } from "../exact/sum";
import type { MeasureDef, Numeric, SourceDef } from "../model/types";
import { exprLinearTerms } from "../model/validate/expr";
import type { Cell } from "../query/types";
import type { Primitive } from "../types/primitives";
import type { OracleInput, SourceRow } from "./data";
import { evalExpr } from "./expr";
import { cellOf, divide, exactNum, numOf } from "./number";

type Ctx = { input: OracleInput; source: SourceDef };
type OfMeasure = Exclude<MeasureDef, { kind: "ratio" | "count" }>;
type ExactMeasure = Extract<MeasureDef, { kind: "sum" | "min" | "max" | "avg" }> & {
	numeric: Exclude<Numeric, "float">;
};

function floats(ctx: Ctx, rows: readonly SourceRow[], of: OfMeasure): number[] {
	return rows.flatMap((row) => {
		const value =
			typeof of.of === "string"
				? (row.data[of.of] ?? null)
				: evalExpr({ input: ctx.input, row }, of.of);
		return typeof value === "number" && Number.isFinite(value) ? [value] : [];
	});
}

/** A stored exact value as minor units: an integer, or decimal text at the scale. */
function minorUnits(value: Primitive, numeric: Exclude<Numeric, "float">): bigint | null {
	if (typeof value === "number" && Number.isInteger(value) && numeric.stored === "minor_units")
		return BigInt(value);
	if (typeof value === "string" && numeric.stored === "minor_units" && /^-?\d+$/u.test(value))
		return BigInt(value);
	if (value === null || numeric.stored !== "decimal") return null;
	return parseExact(String(value), numeric.scale) ?? null;
}

function exactSum(rows: readonly SourceRow[], measure: ExactMeasure) {
	const terms = exprLinearTerms(measure.of);
	const coefficients = terms.map((term) => BigInt(term.coefficient));
	const operands = rows.map((row) =>
		terms.map((term) => minorUnits(row.data[term.column] ?? null, measure.numeric)),
	);
	return sumLinear(coefficients, operands);
}

/** Continuous percentile over the sorted values, by linear interpolation. */
function percentile(values: readonly number[], p: number): Cell {
	if (values.length === 0) return null;
	const sorted = values.toSorted((a, b) => a - b);
	const rank = (p / 100) * (sorted.length - 1);
	const low = Math.floor(rank);
	const [a = 0, b = a] = [sorted[low], sorted[Math.min(low + 1, sorted.length - 1)]];
	return a + (b - a) * (rank - low);
}

function countCell(
	rows: readonly SourceRow[],
	measure: Extract<MeasureDef, { kind: "count" }>,
): Cell {
	if (measure.distinct === undefined) return { t: "int", v: String(rows.length) };
	const column = measure.distinct;
	const seen = new Set(
		rows.flatMap((row) =>
			(row.data[column] ?? null) === null ? [] : [canonical(row.data[column])],
		),
	);
	return { t: "int", v: String(seen.size) };
}

function floatCell(ctx: Ctx, rows: readonly SourceRow[], measure: OfMeasure): Cell {
	const values = floats(ctx, rows, measure);
	if (values.length === 0) return null;
	if (measure.kind === "percentile") return percentile(values, measure.p);
	if (measure.kind === "min" || measure.kind === "max") return Math[measure.kind](...values);
	const total = values.reduce((a, b) => a + b, 0);
	return measure.kind === "avg" ? total / values.length : total;
}

function exactCell(rows: readonly SourceRow[], measure: ExactMeasure): Cell {
	const { scale } = measure.numeric;
	if (measure.kind === "min" || measure.kind === "max") {
		const column = typeof measure.of === "string" ? measure.of : "";
		const values = rows.flatMap((row) => {
			const v = minorUnits(row.data[column] ?? null, measure.numeric);
			return v === null ? [] : [v];
		});
		if (values.length === 0) return null;
		const pick = values.reduce((a, b) => ((measure.kind === "min" ? b < a : b > a) ? b : a));
		return cellOf(exactNum(pick, scale), false);
	}
	const { sum, count } = exactSum(rows, measure);
	if (sum === null) return null;
	if (measure.kind !== "avg") return cellOf(exactNum(sum, scale), false);
	return cellOf(divide(exactNum(sum, scale), exactNum(BigInt(count), 0)), true);
}

/** One measure over a group's rows, after the measure's own filter. */
export function measureCell(
	ctx: Ctx,
	rows: readonly SourceRow[],
	measure: MeasureDef,
	byName: (name: string) => Cell,
): Cell {
	if (measure.kind === "ratio") {
		const [n, d] = [numOf(byName(measure.numerator)), numOf(byName(measure.denominator))];
		return n === null || d === null ? null : cellOf(divide(n, d), true);
	}
	if (measure.kind === "count") return countCell(rows, measure);
	if (measure.kind === "percentile" || measure.numeric === "float")
		return floatCell(ctx, rows, measure);
	return exactCell(rows, { ...measure, numeric: measure.numeric });
}
