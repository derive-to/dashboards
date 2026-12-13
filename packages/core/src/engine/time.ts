import { EngineError } from "../error/refusal";
import { resolveDimension } from "../model/member";
import type { DimensionDef } from "../model/types";
import type { WireQuery } from "../query/types";
import { formatTextTime } from "../time/instant";
import type { Span } from "../time/range";
import { firstDateFrom } from "../time/zone";
import type { Build } from "./build";
import { instantSql } from "./members";
import { type Fragment, ident, sql } from "./sql";

export type TimeDim = Extract<DimensionDef, { kind: "time" }>;

export { bucketSql } from "./bucket";
export type { Span };

export function factTime(b: Pick<Build, "model">, source: string, dimension: string): TimeDim {
	const resolved = resolveDimension(b.model, source, dimension);
	if (resolved?.join !== undefined || resolved?.dimension.kind !== "time") {
		throw new EngineError("TIME_UNKNOWN", `"${dimension}" is not a time dimension of the fact.`);
	}
	return resolved.dimension;
}

export function queryTime(b: Pick<Build, "model">, query: WireQuery): TimeDim | undefined {
	const time = query.time;
	if (time === undefined) return undefined;
	const dim = factTime(b, query.source, time.dimension);
	if (dim.storage === "date" && time.grain === "hour") {
		throw new EngineError("GRAIN_INVALID", "A date has no hours; use day or longer.");
	}
	return dim;
}

/** Whether a storage's range compares the column itself, in its own type. */
const nativeRange = (dim: TimeDim) => dim.storage === "timestamptz" || dim.storage === "date";

/** The row's instant as a lateral join, and whether only a level that reads the bucket needs it. */
export type InstantOnce = { join: Fragment; at: Fragment; bucketOnly: boolean };

/**
 * The row's instant, computed once per row when the query's bucket or range reads it: a
 * fenced lateral subquery, so neither repeats its parse or arithmetic (a bucket reads the
 * instant once per clock-change segment, a text range twice). A range of a `timestamptz` or
 * `date` column compares the column, and a date's bucket reads its day, so neither needs it;
 * then a level that does not read the bucket (the groups, a rank, a total) joins none.
 */
export function instantOnce(
	b: Build,
	query: WireQuery,
	dim: TimeDim | undefined,
	span: Span | undefined,
): InstantOnce | undefined {
	if (dim === undefined || span === undefined) return undefined;
	const bucket = query.time?.grain !== undefined && dim.storage !== "date";
	if (!bucket && nativeRange(dim)) return undefined;
	const value = sql`SELECT ${instantSql(b, "f", dim)} AS ${ident("v")} OFFSET 0`;
	return {
		join: sql`CROSS JOIN LATERAL (${value}) AS ${ident("instant")}`,
		at: ident("instant", "v"),
		bucketOnly: nativeRange(dim),
	};
}

/** The rows in the span. `at`: the row's instant, when it is computed once already. */
export function rangeSql(b: Build, dim: TimeDim, span: Span, at: Fragment | undefined): Fragment {
	const alias = "f";
	const column = ident(alias, dim.column);
	if (dim.storage === "date") {
		const zone = b.calendar.timezone;
		const [from, to] = [firstDateFrom(span.from, zone), firstDateFrom(span.to, zone)];
		return sql`${column} >= CAST(${from} AS date) AND ${column} < CAST(${to} AS date)`;
	}
	if (dim.storage === "timestamptz") {
		const [from, to] = [formatTextTime(span.from), formatTextTime(span.to)];
		return sql`${column} >= CAST(${from} AS timestamptz) AND ${column} < CAST(${to} AS timestamptz)`;
	}
	const instant = at ?? instantSql(b, alias, dim);
	// Instants are exact bigints; they go as their digits, which the bigint comparison reads.
	const [from, to] = [String(span.from), String(span.to)];
	return sql`${instant} >= CAST(${from} AS bigint) AND ${instant} < CAST(${to} AS bigint)`;
}
