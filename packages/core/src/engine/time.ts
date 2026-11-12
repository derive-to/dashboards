import { EngineError } from "../error/refusal";
import { resolveDimension } from "../model/member";
import type { DimensionDef } from "../model/types";
import type { Grain, WireQuery } from "../query/types";
import { formatTextTime, MICROS_PER_DAY, MICROS_PER_HOUR } from "../time/instant";
import type { Span } from "../time/range";
import { firstDateFrom, lastChange, type OffsetSegment, offsetSegments } from "../time/zone";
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
/**
 * The last clock change at or before each row's instant, by segment: an hour bucket never
 * starts before it (see `time/bucket.ts`). Before the first segment, the change before the span.
 */
function changeSql(
	instant: Fragment,
	segments: readonly OffsetSegment[],
	span: Span,
	zone: string,
): Fragment {
	const first = lastChange(span.from, zone) ?? Number.MIN_SAFE_INTEGER;
	const arms = segments.map(
		(s, i) =>
			sql`WHEN ${instant} < ${keyword(String(s.to))} THEN ${keyword(String(i === 0 ? first : s.from))}`,
	);
	const last = segments.at(-1)?.from ?? first;
	return sql`CASE ${join(arms, sql` `)} ELSE ${keyword(String(segments.length > 1 ? last : first))} END`;
}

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
		const wall = sql`(${instant} - ((${local} % ${h}) + ${h}) % ${h})`;
		return sql`greatest(${wall}, ${changeSql(instant, segments, span, b.calendar.timezone)})`;
	}
	const day = sql`CAST(floor(CAST(${local} AS numeric) / ${keyword(String(MICROS_PER_DAY))}) AS bigint)`;
	return b.dialect.bucketDay(day, grain, b.calendar);
}
