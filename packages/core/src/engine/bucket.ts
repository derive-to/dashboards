import { EngineError } from "../error/refusal";
import type { Grain } from "../query/types";
import { hourStart } from "../time/bucket";
import { MICROS_PER_DAY, MICROS_PER_HOUR, type Micros } from "../time/instant";
import type { Span } from "../time/range";
import { lastChange, type OffsetSegment, offsetSegments } from "../time/zone";
import type { Build } from "./build";
import { instantSql } from "./members";
import { type Fragment, ident, join, keyword, sql } from "./sql";
import type { TimeDim } from "./time";

type ZonedSpan = Span & { zone: string };

function bySegment(
	instant: Fragment,
	segments: readonly OffsetSegment[],
	value: (segment: OffsetSegment, index: number) => Micros | number,
): Fragment {
	const parts = segments.map((segment, i) => ({
		to: keyword(String(segment.to)),
		result: keyword(String(value(segment, i))),
	}));
	const last = parts.pop()?.result ?? keyword("0");
	if (parts.length === 0) return last;
	const arms = parts.map(({ to, result }) => sql`WHEN ${instant} < ${to} THEN ${result}`);
	return sql`CASE ${join(arms, sql` `)} ELSE ${last} END`;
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
	const first = lastChange(span.from, span.zone);
	const boundary = (s: OffsetSegment, i: number) => (i === 0 ? first : s.from);
	const none = -(2n ** 62n);
	const change = bySegment(instant, segments, (s, i) => boundary(s, i) ?? none);
	const start = bySegment(instant, segments, (s, i) => {
		const at = boundary(s, i);
		return at === undefined ? none : hourStart(at, span.zone);
	});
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
		if (grain === "hour")
			throw new EngineError("GRAIN_INVALID", "A date has no hours; use day or longer.");
		return b.dialect.bucketDay(b.dialect.dateEpochDay(ident(alias, dim.column)), grain, b.calendar);
	}
	const instant = sql`CAST(${at ?? instantSql(b, alias, dim)} AS bigint)`;
	const segments = offsetSegments(span, b.calendar.timezone);
	const offset = bySegment(instant, segments, (s) => s.offsetMinutes * 60_000_000);
	const local = sql`(${instant} + ${offset})`;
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
