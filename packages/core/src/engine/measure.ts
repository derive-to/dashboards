import { EngineError } from "../error/refusal";
import { resolveMeasure } from "../model/member";
import type { MeasureDef } from "../model/types";
import { type BoundFilter, isBound, type WireFilter } from "../query/filter";
import type { WireQuery } from "../query/types";
import { cellOf, divide, numOf } from "../result/number";
import type { Build, Scope } from "./build";
import { filterSql } from "./filter";
import { countCols, exactCols, floatCols, type MeasureCols, ratioParts, text } from "./numbers";
import { type Fragment, ident, join, sql } from "./sql";

export type { MeasureCols };

export function bound(filter: WireFilter | undefined): BoundFilter | undefined {
	if (filter === undefined || isBound(filter)) return filter;
	throw new EngineError("FILTER_UNBOUND", "Resolve viewer values before running a query.");
}

function filterClause(
	b: Build,
	scope: Scope,
	filters: readonly (WireFilter | undefined)[],
): Fragment {
	const active = filters.flatMap((f) => {
		const ok = bound(f);
		return ok === undefined ? [] : [filterSql(b, scope, ok)];
	});
	return active.length === 0 ? sql`` : sql` FILTER (WHERE ${join(active, sql` AND `)})`;
}

/** One measure over a group: its own `where` and the query line's filter narrow the rows first. */
export function measureCols(
	b: Build,
	scope: Scope,
	def: MeasureDef,
	line: WireFilter | undefined,
): MeasureCols {
	if (def.kind === "ratio") {
		const operand = (name: string) => {
			const found = b.model.sources[scope.source]?.measures[name];
			if (found === undefined)
				throw new EngineError("MEASURE_UNKNOWN", `There is no measure "${name}".`);
			return measureCols(b, scope, found, line);
		};
		const [n, d] = [operand(def.numerator), operand(def.denominator)];
		return ratioParts(n, d, {
			additive: n.additive === true && d.additive === true,
			decode: (raw) => {
				const [x, y] = [
					numOf(n.decode(raw.slice(0, n.sql.length))),
					numOf(d.decode(raw.slice(n.sql.length))),
				];
				return x === null || y === null ? null : cellOf(divide(x, y), true);
			},
		});
	}
	const where = filterClause(b, scope, [def.where, line]);
	if (def.kind === "count") {
		if (def.distinct === undefined) return countCols(b, sql`count(*)${where}`);
		// A distinct count of the rows left out is not the difference of distinct counts, nor
		// is a distinct count of rows the sum of its parts'.
		const column = ident(scope.alias, def.distinct);
		const key = b.dialect.physicalKey?.(column) ?? column;
		const agg = sql`count(DISTINCT ${key})${where}`;
		return {
			order: agg,
			sql: [b.dialect.cast(agg, "text")],
			decode: ([raw]) => ({ t: "int", v: text(raw) ?? "0" }),
		};
	}
	if (def.kind === "percentile" || def.numeric === "float") return floatCols(b, scope, def, where);
	return exactCols(b, scope, { ...def, numeric: def.numeric }, where);
}

/** The filters measures read, so their joins are in the statement's scope. */
export function measureFilters(
	b: Build,
	source: string,
	def: MeasureDef,
	line: WireFilter | undefined,
): BoundFilter[] {
	if (def.kind === "ratio") {
		const measures = b.model.sources[source]?.measures ?? {};
		return [def.numerator, def.denominator].flatMap((name) => {
			const operand = measures[name];
			return operand === undefined ? [] : measureFilters(b, source, operand, line);
		});
	}
	return [def.where, line].flatMap((f) => {
		const ok = bound(f);
		return ok === undefined ? [] : [ok];
	});
}

/** The query's measure lines with their definitions; an unknown one is refused. */
export function queryMeasures(
	b: Pick<Build, "model">,
	query: WireQuery,
): { member: string; def: MeasureDef; line: WireFilter | undefined }[] {
	return query.measures.map((m) => {
		const def = resolveMeasure(b.model, query.source, m.measure);
		if (def === undefined)
			throw new EngineError("MEASURE_UNKNOWN", `"${m.measure}" is not a measure.`);
		return { member: m.measure, def, line: m.filter };
	});
}
