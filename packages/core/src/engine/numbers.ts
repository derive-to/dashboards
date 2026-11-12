import type { MeasureDef, Numeric } from "../model/types";
import { exprLinearTerms } from "../model/validate/expr";
import type { Cell } from "../query/types";
import { cellOf, divide, exactNum } from "../result/number";
import type { Build, Scope } from "./build";
import { exprSql } from "./members";
import { type Fragment, ident, join, keyword, sql } from "./sql";

/**
 * The SQL columns one measure needs, and how they become its cell. `order` is the aggregate
 * itself, uncast, when the database can rank groups by it in the same order the shape step
 * would (count, sum, min and max); avg, ratio and percentile rank from their operands.
 */
export type MeasureCols = {
	sql: readonly Fragment[];
	decode: (raw: readonly unknown[]) => Cell;
	order?: Fragment;
};

type Exact = Exclude<Numeric, "float">;

/** Driver text or number as text; anything else is no value. */
export function text(raw: unknown): string | null {
	if (typeof raw === "string") return raw;
	if (typeof raw === "number" || typeof raw === "bigint") return raw.toString();
	return null;
}

function float(raw: unknown): Cell {
	const value = typeof raw === "number" ? raw : Number(text(raw) ?? Number.NaN);
	return Number.isFinite(value) ? value : null;
}

/** A stored exact value as a whole number of minor units, or null when it is not one. */
function minorUnits(b: Build, column: Fragment, numeric: Exact): Fragment {
	const value = b.dialect.cast(column, "numeric");
	if (numeric.stored === "minor_units") return value;
	const shift = keyword(`1${"0".repeat(numeric.scale)}`);
	return sql`CASE WHEN ${value} = round(${value}, ${keyword(String(numeric.scale))}) THEN trunc(${value} * ${shift}) END`;
}

export type OfMeasure = Extract<MeasureDef, { of: unknown }>;

function rowExact(b: Build, scope: Scope, def: OfMeasure & { numeric: Exact }): Fragment {
	const terms = exprLinearTerms(def.of).map(
		(t) =>
			sql`${keyword(String(t.coefficient))} * ${minorUnits(b, ident(scope.alias, t.column), def.numeric)}`,
	);
	return sql`(${join(terms, sql` + `)})`;
}

export function exactCols(
	b: Build,
	scope: Scope,
	def: OfMeasure & { numeric: Exact },
	where: Fragment,
): MeasureCols {
	const { scale } = def.numeric;
	const asText = (agg: Fragment) => b.dialect.cast(sql`${agg}${where}`, "text");
	const minor = (raw: unknown) => {
		const t = text(raw);
		return t === null ? null : BigInt(t);
	};
	if (def.kind === "min" || def.kind === "max") {
		const value = rowExact(b, scope, def);
		const agg = sql`${keyword(def.kind)}(${value})${where}`;
		return {
			order: agg,
			sql: [b.dialect.cast(agg, "text")],
			decode: ([raw]) => {
				const n = minor(raw);
				return n === null ? null : cellOf(exactNum(n, scale), false);
			},
		};
	}
	const value = rowExact(b, scope, def);
	const sum = asText(sql`sum(${value})`);
	if (def.kind !== "avg") {
		return {
			order: sql`sum(${value})${where}`,
			sql: [sum],
			decode: ([raw]) => {
				const n = minor(raw);
				return n === null ? null : cellOf(exactNum(n, scale), false);
			},
		};
	}
	return {
		sql: [sum, asText(sql`count(${value})`)],
		decode: ([s, c]) => {
			const [n, count] = [minor(s), minor(c) ?? 0n];
			return n === null ? null : cellOf(divide(exactNum(n, scale), exactNum(count, 0)), true);
		},
	};
}

export function floatCols(b: Build, scope: Scope, def: OfMeasure, where: Fragment): MeasureCols {
	const ctx = { b, alias: scope.alias, source: scope.source };
	const value = b.dialect.cast(
		typeof def.of === "string" ? ident(scope.alias, def.of) : exprSql(ctx, def.of),
		"float",
	);
	const agg =
		def.kind === "percentile"
			? b.dialect.percentile(value, def.p)
			: sql`${keyword(def.kind)}(${value})`;
	const cols = { sql: [sql`${agg}${where}`], decode: ([raw]: readonly unknown[]) => float(raw) };
	return def.kind === "percentile" || def.kind === "avg"
		? cols
		: { ...cols, order: sql`${agg}${where}` };
}
