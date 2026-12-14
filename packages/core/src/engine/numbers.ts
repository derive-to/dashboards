import { OPERAND_LIMIT } from "../exact/stored";
import { formatExact } from "../exact/text";
import { decimalColumns, readColumns } from "../model/storage";
import type { MeasureDef, Numeric } from "../model/types";
import { exprLinearTerms } from "../model/validate/expr";
import type { Cell, WireQuery } from "../query/types";
import { cellOf, divide, exactNum } from "../result/number";
import type { Build, Scope } from "./build";
import { exprSql } from "./members";
import { type Fragment, ident, join, keyword, sql } from "./sql";

/**
 * The SQL columns one measure needs, and how they become its cell. `order` is the aggregate
 * itself, uncast, when the database can rank groups by it in the same order the shape step
 * would (count, sum, min and max); avg, ratio and percentile rank from their operands.
 */
export type MeasureCols = Finished & {
	decode: (raw: readonly unknown[]) => Cell;
	/**
	 * Every column is a whole number (a count, or a sum of minor units) that adds up over
	 * disjoint sets of rows, a null column being zero: the measure of the rows a set of groups
	 * leaves out is the column-wise difference. Exact counts and sums, not float sums.
	 */
	additive?: boolean;
	/**
	 * Set when the columns are a function (`finish`) of aggregates that merge over disjoint
	 * sets of rows: a count or sum is the sum of the parts' counts or sums, a min the min of
	 * their mins. Then groups can be aggregated in two steps, and the total of every group read
	 * beside them. Absent for a distinct count and a percentile.
	 */
	parts?: { aggs: readonly Part[]; finish: (aggs: readonly Fragment[]) => Finished };
};

/** The columns of a measure over some aggregates, and the aggregate the database ranks by. */
type Finished = { sql: readonly Fragment[]; order?: Fragment };

/** An aggregate over rows, and how its values over disjoint sets of rows merge into one. */
export type Part = { agg: Fragment; merge: "sum" | "min" | "max" };

/** A measure whose columns are `finish` of `aggs`. */
function fromParts(
	aggs: readonly Part[],
	finish: (aggs: readonly Fragment[]) => Finished,
	rest: Pick<MeasureCols, "decode" | "additive">,
): MeasureCols {
	return { ...rest, ...finish(aggs.map((a) => a.agg)), parts: { aggs, finish } };
}

/** `merge` of an aggregate's values, as a SQL aggregate (with `over`, a window). */
export const mergeOf = (part: Part, value: Fragment, over: Fragment = sql``): Fragment =>
	sql`${keyword(part.merge)}(${value})${over}`;

/**
 * The same measure over aggregates that are each the merge of `values` (one per part, in
 * order): the outer step of a two-step aggregate, whose inner step selected the parts.
 */
export function merged(m: MeasureCols, values: readonly Fragment[]): MeasureCols {
	const parts = m.parts;
	if (parts === undefined) throw new TypeError("A measure without parts cannot be merged.");
	const aggs = parts.aggs.map((a, i) => ({ ...a, agg: mergeOf(a, values[i] ?? sql`NULL`) }));
	const additive = m.additive === undefined ? {} : { additive: m.additive };
	return fromParts(aggs, parts.finish, { decode: m.decode, ...additive });
}

/**
 * A measure's columns over the groups of a grouped statement in each window `over`: with
 * `OVER ()` its total, partitioned by the keys a group's over every bucket.
 */
export function windowOf(m: MeasureCols, over: Fragment = sql` OVER ()`): Finished {
	const parts = m.parts;
	if (parts === undefined) throw new TypeError("A measure without parts has no total of groups.");
	return parts.finish(parts.aggs.map((a) => mergeOf(a, a.agg, over)));
}

/** A ratio of two measures with parts has the parts of both. */
export function ratioParts(
	n: MeasureCols,
	d: MeasureCols,
	rest: Pick<MeasureCols, "decode" | "additive">,
): MeasureCols {
	const [np, dp] = [n.parts, d.parts];
	if (np === undefined || dp === undefined) return { ...rest, sql: [...n.sql, ...d.sql] };
	const width = np.aggs.length;
	return fromParts(
		[...np.aggs, ...dp.aggs],
		(aggs) => ({
			sql: [...np.finish(aggs.slice(0, width)).sql, ...dp.finish(aggs.slice(width)).sql],
		}),
		rest,
	);
}

const anyOf = (tests: readonly Fragment[]) =>
	tests.length === 0 ? sql`FALSE` : sql`(${join(tests, sql` OR `)})`;

/**
 * A stored exact value on one row, as a level that merges by max: 2 for a
 * NaN in a decimal column (refused), 1 for a value that is no operand (`operand` gives none:
 * it is unread, and `sqlUnread` counts it), 0 when every value is one. A level reads it as a
 * window over every group, so a NaN in any row is refused and an unread value noted, whichever
 * group it falls in and whatever a LIMIT keeps, with no statement of its own.
 */
export function storedLevel(b: Build, query: WireQuery, alias: string): Fragment | undefined {
	const columns = readColumns(b.model, query).flatMap((c) => (c.kind === "exact" ? [c] : []));
	if (columns.length === 0) return undefined;
	const nan = decimalColumns(b.model, query).map((c) => b.dialect.notFinite(ident(alias, c)));
	const unread = columns.map((c) => {
		const column = ident(alias, c.column);
		return operand(b, column, c.numeric).unread;
	});
	return sql`CASE WHEN ${anyOf(nan)} THEN 2 WHEN ${anyOf(unread)} THEN 1 ELSE 0 END`;
}
export function storedPart(b: Build, query: WireQuery, alias: string): Part | undefined {
	const level = storedLevel(b, query, alias);
	if (level === undefined) return;
	return { agg: sql`max(${level})`, merge: "max" };
}

/** A count of rows: the sum of the parts' counts. */
export function countCols(b: Build, agg: Fragment): MeasureCols {
	return fromParts(
		[{ agg, merge: "sum" }],
		([n = agg]) => ({ order: n, sql: [b.dialect.cast(n, "text")] }),
		{ additive: true, decode: ([raw]) => ({ t: "int", v: text(raw) ?? "0" }) },
	);
}

/** Each column of `whole` less the same column of every part: the rows the parts leave out. */
export function columnsLess(
	whole: readonly unknown[],
	parts: readonly (readonly unknown[])[],
): string[] {
	const int = (raw: unknown) => BigInt(text(raw) ?? "0");
	return whole.map((w, i) => parts.reduce((rest, part) => rest - int(part[i]), int(w)).toString());
}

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

/** Check the bound before scaling. Even multiplying by 100 can overflow a valid numeric. */
export function operand(b: Build, column: Fragment, numeric: Exact) {
	if (b.dialect.minorUnits) {
		const units = b.dialect.minorUnits(column, numeric);
		return { units, unread: sql`(${column} IS NOT NULL AND ${units} IS NULL)` };
	}
	const value = b.dialect.cast(column, "numeric");
	const scale = numeric.stored === "minor_units" ? 0 : numeric.scale;
	const limit = keyword(formatExact(OPERAND_LIMIT, scale));
	const valid = sql`(abs(${value}) < ${limit} AND ${value} = trunc(${value},${scale}))`;
	const whole = scale === 0 ? value : sql`${value} * ${keyword(String(10n ** BigInt(scale)))}`;
	return {
		units: sql`CASE WHEN ${valid} THEN trunc(${whole}) END`,
		unread: sql`(${column} IS NOT NULL AND NOT ${valid})`,
	};
}

export type OfMeasure = Extract<MeasureDef, { of: unknown }>;

export function rowExact(b: Build, scope: Scope, def: OfMeasure & { numeric: Exact }): Fragment {
	const terms = exprLinearTerms(def.of).map((t) => {
		const { units } = operand(b, ident(scope.alias, t.column), def.numeric);
		if (t.coefficient === 1) return units;
		return (
			b.dialect.scaleUnits?.(units, t.coefficient) ??
			sql`${keyword(String(t.coefficient))} * ${units}`
		);
	});
	return sql`(${join(terms, sql` + `)})`;
}

export function exactCols(
	b: Build,
	scope: Scope,
	def: OfMeasure & { numeric: Exact },
	where: Fragment,
): MeasureCols {
	const { scale } = def.numeric;
	const asText = (agg: Fragment) => b.dialect.cast(agg, "text");
	const minor = (raw: unknown) => {
		const t = text(raw);
		return t === null ? null : BigInt(t);
	};
	const value = rowExact(b, scope, def);
	if (def.kind === "min" || def.kind === "max") {
		const part: Part = { agg: sql`${keyword(def.kind)}(${value})${where}`, merge: def.kind };
		return fromParts([part], ([agg = part.agg]) => ({ order: agg, sql: [asText(agg)] }), {
			decode: ([raw]) => {
				const n = minor(raw);
				return n === null ? null : cellOf(exactNum(n, scale), false);
			},
		});
	}
	// The count of values says whether there are any: the sum of none is no value, also when
	// the sum and the count are differences (Other as the total less the kept groups).
	const parts: Part[] = [
		{ agg: sql`sum(${value})${where}`, merge: "sum" },
		{ agg: sql`count(${value})${where}`, merge: "sum" },
	];
	const sumOf = (s: unknown, c: unknown) => ((minor(c) ?? 0n) === 0n ? null : minor(s));
	const average = def.kind === "avg";
	return fromParts(
		parts,
		([s = sql`NULL`, c = sql`NULL`]) => ({
			sql: [asText(s), asText(c)],
			...(average ? {} : { order: s }),
		}),
		{
			additive: true,
			decode: ([s, c]) => {
				const n = sumOf(s, c);
				if (n === null) return null;
				if (!average) return cellOf(exactNum(n, scale), false);
				return cellOf(divide(exactNum(n, scale), exactNum(minor(c) ?? 0n, 0)), true);
			},
		},
	);
}

/**
 * A float measure. An average is the sum of values over their count, as Postgres's avg
 * computes it, in two parts that merge; a percentile has no parts.
 */
export function floatCols(b: Build, scope: Scope, def: OfMeasure, where: Fragment): MeasureCols {
	const ctx = { b, alias: scope.alias, source: scope.source };
	const value = b.dialect.cast(
		typeof def.of === "string" ? ident(scope.alias, def.of) : exprSql(ctx, def.of),
		"float",
	);
	const decode = ([raw]: readonly unknown[]) => float(raw);
	if (def.kind === "percentile")
		return { sql: [sql`${b.dialect.percentile(value, def.p)}${where}`], decode };
	if (def.kind === "avg") {
		const parts: Part[] = [
			{ agg: sql`sum(${value})${where}`, merge: "sum" },
			{ agg: sql`count(${value})${where}`, merge: "sum" },
		];
		const over = ([s = sql`NULL`, c = sql`NULL`]: readonly Fragment[]) => ({
			sql: [sql`${b.dialect.cast(s, "float")} / ${b.dialect.cast(sql`nullif(${c}, 0)`, "float")}`],
		});
		return fromParts(parts, over, { decode });
	}
	const part: Part = { agg: sql`${keyword(def.kind)}(${value})${where}`, merge: def.kind };
	return fromParts([part], ([agg = part.agg]) => ({ order: agg, sql: [agg] }), { decode });
}
