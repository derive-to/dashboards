import type { WireQuery } from "../query/types";
import { resolveDimension, resolveMeasure } from "./member";
import type { MeasureDef, Model, Numeric, TimeStorage } from "./types";
import { exprLinearTerms } from "./validate/expr";

/** A stored column a query reads by its declared storage, whose values may not read as it. */
export type ReadColumn =
	| { kind: "time"; column: string; storage: TimeStorage }
	| { kind: "exact"; column: string; numeric: Exclude<Numeric, "float"> };

function exactOf(model: Model, source: string, def: MeasureDef): ReadColumn[] {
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
export function readColumns(model: Model, query: WireQuery): ReadColumn[] {
	const exact = query.measures.flatMap((m) => {
		const def = resolveMeasure(model, query.source, m.measure);
		return def === undefined ? [] : exactOf(model, query.source, def);
	});
	const seen = new Set<string>();
	return [...timeOf(model, query), ...exact].filter((c) => {
		const id = `${c.kind} ${c.column}`;
		if (seen.has(id)) return false;
		seen.add(id);
		return true;
	});
}

/**
 * The `decimal` columns a query's exact measures read. A Postgres `numeric` column can hold
 * NaN, which is not an exact value, so every engine checks these columns over the query's
 * filtered rows and refuses with NUMERIC_STORAGE before any answer is returned.
 */
export function decimalColumns(model: Model, query: WireQuery): string[] {
	return readColumns(model, query).flatMap((c) =>
		c.kind === "exact" && c.numeric.stored === "decimal" ? [c.column] : [],
	);
}
