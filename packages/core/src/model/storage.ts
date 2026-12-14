import { EngineError } from "../error/refusal";
import type { WireQuery } from "../query/types";
import { resolveDimension, resolveMeasure } from "./member";
import type { MeasureDef, Model, Numeric, TimeStorage } from "./types";
import { exprLinearTerms } from "./validate/expr";

type ExactColumn = { kind: "exact"; column: string; numeric: Exclude<Numeric, "float"> };
type QueryError = new (code: "QUERY_INVALID", message: string) => Error;

/** A stored column a query reads by its declared storage, whose values may not read as it. */
export type ReadColumn = { kind: "time"; column: string; storage: TimeStorage } | ExactColumn;

function exactOf(model: Model, source: string, def: MeasureDef): ExactColumn[] {
	if (def.kind === "ratio") {
		const measures = model.sources[source]?.measures ?? {};
		return [def.numerator, def.denominator].flatMap((name) => {
			const operand = measures[name];
			return operand === undefined ? [] : exactOf(model, source, operand);
		});
	}
	if (def.kind === "count" || def.kind === "percentile" || def.numeric === "float") return [];
	const numeric = def.numeric;
	return exprLinearTerms(def.of).map((t) => ({ kind: "exact", column: t.column, numeric }));
}

function timeOf(model: Model, query: WireQuery): ReadColumn[] {
	if (query.time === undefined) return [];
	const resolved = resolveDimension(model, query.source, query.time.dimension);
	if (resolved?.join !== undefined || resolved?.dimension.kind !== "time") return [];
	return [{ kind: "time", column: resolved.dimension.column, storage: resolved.dimension.storage }];
}

/**
 * The stored columns a query reads by their storage, each once, in the one order every engine
 * counts them in: its time dimension's column, then each exact measure's columns. A value of
 * one of them that does not read is left out of the answer and counted (`Unread`).
 */
export function readColumns(
	model: Model,
	query: WireQuery,
	Invalid: QueryError = EngineError,
): ReadColumn[] {
	const exact = query.measures.flatMap((m) => {
		const def = resolveMeasure(model, query.source, m.measure);
		return def === undefined ? [] : exactOf(model, query.source, def);
	});
	const seen = new Map<string, ExactColumn>();
	for (const c of exact) {
		const prior = seen.get(c.column)?.numeric;
		if (prior === undefined) seen.set(c.column, c);
		else if (
			prior.stored !== c.numeric.stored ||
			(prior.stored === "decimal" && prior.scale !== c.numeric.scale)
		)
			throw new Invalid(
				"QUERY_INVALID",
				`Exact measures on "${query.source}.${c.column}" must use the same storage and, for decimals, the same scale. Query them separately or align their declarations.`,
			);
	}
	return [...timeOf(model, query), ...seen.values()];
}

/**
 * The `decimal` columns a query's exact measures read. A Postgres `numeric` column can hold
 * NaN, which is not an exact value, so every engine checks these columns over the query's
 * filtered rows and refuses with NUMERIC_STORAGE before any answer is returned.
 */
export function decimalColumns(
	model: Model,
	query: WireQuery,
	Invalid: QueryError = EngineError,
): string[] {
	return readColumns(model, query, Invalid).flatMap((c) =>
		c.kind === "exact" && c.numeric.stored === "decimal" ? [c.column] : [],
	);
}
