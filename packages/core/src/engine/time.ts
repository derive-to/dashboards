import { EngineError } from "../error/refusal";
import { resolveDimension } from "../model/member";
import type { DimensionDef } from "../model/types";
import type { Grain, WireQuery } from "../query/types";
import { formatTextTime, MICROS_PER_DAY, MICROS_PER_HOUR } from "../time/instant";
import type { Span } from "../time/range";
import { firstDateFrom, offsetSegments } from "../time/zone";
import type { Build } from "./build";
import { instantSql } from "./members";
import { type Fragment, ident, join, keyword, sql } from "./sql";

type TimeDim = Extract<DimensionDef, { kind: "time" }>;

export function queryTime(b: Build, query: WireQuery): TimeDim | undefined {
	const time = query.time;
	if (time === undefined) return undefined;
	const resolved = resolveDimension(b.model, query.source, time.dimension);
	if (resolved?.join !== undefined || resolved?.dimension.kind !== "time") {
		throw new EngineError(
			"TIME_UNKNOWN",
			`"${time.dimension}" is not a time dimension of the fact.`,
		);
	}
	if (resolved.dimension.storage === "date" && time.grain === "hour") {
		throw new EngineError("GRAIN_INVALID", "A date has no hours; use day or longer.");
	}
	return resolved.dimension;
}

export function rangeSql(b: Build, alias: string, dim: TimeDim, span: Span): Fragment {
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
	const instant = instantSql(b, alias, dim);
	return sql`${instant} >= ${span.from} AND ${instant} < ${span.to}`;
}

/** The bucket a row falls in: the hour's start in micros, or the epoch day a longer bucket starts on. */
export function bucketSql(b: Build, dim: TimeDim, grain: Grain, span: Span): Fragment {
	const alias = "f";
	if (dim.storage === "date") {
		if (grain === "hour")
			throw new EngineError("GRAIN_INVALID", "A date has no hours; use day or longer.");
		return b.dialect.bucketDay(b.dialect.dateEpochDay(ident(alias, dim.column)), grain, b.calendar);
	}
	const instant = sql`CAST(${instantSql(b, alias, dim)} AS bigint)`;
	const segments = offsetSegments(span, b.calendar.timezone);
	const arms = segments.map(
		(s) =>
			sql`WHEN ${instant} < ${keyword(String(s.to))} THEN ${keyword(String(s.offsetMinutes * 60_000_000))}`,
	);
	const last = segments.at(-1)?.offsetMinutes ?? 0;
	const local = sql`(${instant} + CASE ${join(arms, sql` `)} ELSE ${keyword(String(last * 60_000_000))} END)`;
	if (grain === "hour") {
		const h = keyword(String(MICROS_PER_HOUR));
		return sql`(${instant} - ((${local} % ${h}) + ${h}) % ${h})`;
	}
	const day = sql`CAST(floor(CAST(${local} AS numeric) / ${keyword(String(MICROS_PER_DAY))}) AS bigint)`;
	return b.dialect.bucketDay(day, grain, b.calendar);
}
