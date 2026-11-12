import type { WireQuery } from "../query/types";
import { resolveMeasure } from "./member";
import type { MeasureDef, Model } from "./types";
import { exprLinearTerms } from "./validate/expr";

function decimalOf(model: Model, source: string, def: MeasureDef): string[] {
	if (def.kind === "ratio") {
		const measures = model.sources[source]?.measures ?? {};
		return [def.numerator, def.denominator].flatMap((name) => {
			const operand = measures[name];
			return operand === undefined ? [] : decimalOf(model, source, operand);
		});
	}
	if (def.kind === "count" || def.kind === "percentile") return [];
	if (def.numeric === "float" || def.numeric.stored !== "decimal") return [];
	return exprLinearTerms(def.of).map((t) => t.column);
}

/**
 * The `decimal` columns a query's exact measures read. A Postgres `numeric` column can hold
 * NaN, which is not an exact value, so every engine checks these columns over the query's
 * filtered rows and refuses with NUMERIC_STORAGE before any answer is returned.
 */
export function decimalColumns(model: Model, query: WireQuery): string[] {
	const columns = query.measures.flatMap((m) => {
		const def = resolveMeasure(model, query.source, m.measure);
		return def === undefined ? [] : decimalOf(model, query.source, def);
	});
	return [...new Set(columns)];
}
