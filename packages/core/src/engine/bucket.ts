import { EngineError } from "../error/refusal";
import type { Grain } from "../query/types";
import { hourStart } from "../time/bucket";
import { MICROS_PER_DAY, MICROS_PER_HOUR, MICROS_PER_MINUTE, type Micros } from "../time/instant";
import type { Span } from "../time/range";
import { lastChange, type OffsetSegment, offsetSegments } from "../time/zone";
import type { Build } from "./build";
import { instantSql } from "./members";
import { type Fragment, ident, join, keyword, sql } from "./sql";
import type { TimeDim } from "./time";

/**
 * A value of the last clock change at or before each row's instant, by segment. Before the
 * first segment, the change before the span; with no change ever, the smallest instant.
 */
type ZonedSpan = Span & { zone: string };

function bySegment(
	instant: Fragment,
	segments: readonly OffsetSegment[],
	span: ZonedSpan,
	value: (change: Micros) => Micros,
): Fragment {
	// Before any change ever: far below any instant, so every row's wall hour is at or after it.
	const none: Micros = -(2n ** 62n);
	const first = lastChange(span.from, span.zone) ?? none;
	const of = (change: Micros) => keyword(String(change === none ? none : value(change)));
	const arms = segments.map(
		(s, i) => sql`WHEN ${instant} < ${keyword(String(s.to))} THEN ${of(i === 0 ? first : s.from)}`,
	);
	const last = segments.length > 1 ? (segments.at(-1)?.from ?? first) : first;
	return sql`CASE ${join(arms, sql` `)} ELSE ${of(last)} END`;
}

/**
 * An hour bucket: the row's wall hour, unless that reaches back past the last clock change;
 * then the bucket the change falls in, computed here by `time/bucket.ts`'s own rule, so the
 * engine and the oracle share one definition.
 */
function hourSql(
	instant: Fragment,
	wall: Fragment,
	segments: readonly OffsetSegment[],
	span: ZonedSpan,
): Fragment {
	const change = bySegment(instant, segments, span, (c) => c);
	const start = bySegment(instant, segments, span, (c) => hourStart(c, span.zone));
	return sql`CASE WHEN ${wall} < ${change} THEN ${start} ELSE ${wall} END`;
}

/** `a` divided by `d` (above zero), rounded down, in bigint: `/` alone rounds toward zero. */
function floorDiv(a: Fragment, d: Micros, op: "/" | "//"): Fragment {
	const by = keyword(String(d));
	return sql`(${a} ${keyword(op)} ${by} - CAST(${a} % ${by} < 0 AS int))`;
}

/** A bucket of `grain` in `span`. `at`: the row's instant, when computed once (`instantOnce`). */
export type BucketOf = { grain: Grain; span: Span; at: Fragment | undefined };

/** A row's bucket. */
export function bucketSql(b: Build, dim: TimeDim, { grain, span, at }: BucketOf): Fragment {
	const alias = "f";
	if (dim.storage === "date") {
		if (grain === "hour" || grain === "minute")
			throw new EngineError("GRAIN_INVALID", "A date has no hours or minutes; use day or longer.");
		return b.dialect.bucketDay(b.dialect.dateEpochDay(ident(alias, dim.column)), grain, b.calendar);
	}
	const instant = sql`CAST(${at ?? instantSql(b, alias, dim)} AS bigint)`;
	if (grain === "minute") {
		const minutes = floorDiv(instant, MICROS_PER_MINUTE, b.dialect.integerDivision ?? "/");
		return sql`(${minutes} * ${keyword(String(MICROS_PER_MINUTE))})`;
	}
	return calendarSql(b, instant, span, grain);
}

function calendarSql(
	b: Build,
	instant: Fragment,
	span: Span,
	grain: Exclude<Grain, "minute">,
): Fragment {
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
		return hourSql(instant, wall, segments, { ...span, zone: b.calendar.timezone });
	}
	return b.dialect.bucketDay(
		floorDiv(local, MICROS_PER_DAY, b.dialect.integerDivision ?? "/"),
		grain,
		b.calendar,
	);
}
