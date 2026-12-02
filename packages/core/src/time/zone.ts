import { type Micros, parseDate } from "./instant";
import type { Span } from "./range";
import { microsOf, type Temporal, zonedAt } from "./temporal";

/** How a naive timestamp column resolves wall-clock times that occur twice or never. */
export type NaiveRule = {
	zone: string;
	ambiguous: "earlier" | "later" | "exclude";
	nonexistent: "shift_forward" | "exclude";
};

/**
 * The instant a naive wall-clock time means in its column's zone, or null when the column's
 * rule excludes it. In a gap, shift_forward moves it later by the gap's length, as Postgres does.
 */
export function resolveNaive(time: Temporal.PlainDateTime, rule: NaiveRule): Micros | null {
	const earlier = time.toZonedDateTime(rule.zone, { disambiguation: "earlier" });
	const later = time.toZonedDateTime(rule.zone, { disambiguation: "later" });
	if (earlier.epochNanoseconds === later.epochNanoseconds) return microsOf(earlier);
	const repeated = earlier.toPlainDateTime().equals(time);
	if (repeated)
		return rule.ambiguous === "exclude"
			? null
			: microsOf(rule.ambiguous === "earlier" ? earlier : later);
	return rule.nonexistent === "exclude" ? null : microsOf(later);
}

/**
 * The first instant of a calendar day in a zone: usually midnight, later on a day that skips
 * it. Where the clocks fall back across midnight, midnight comes twice with the end of the day
 * before in between: the day starts at the later one, so no two days overlap. Where both
 * midnights are the day's own (clocks set back from 01:00), it starts at the first.
 */
export function startOfDate(date: Temporal.PlainDate, zone: string): Micros {
	const first = date.toZonedDateTime(zone);
	const again = date.toPlainDateTime().toZonedDateTime(zone, { disambiguation: "later" });
	if (again.epochNanoseconds <= first.epochNanoseconds) return microsOf(first);
	const before = again.subtract({ microseconds: 1 }).toPlainDate();
	return microsOf(before.equals(date) ? first : again);
}

/** One stretch of time with a single UTC offset, in minutes east of UTC. */
export type OffsetSegment = { from: Micros; to: Micros; offsetMinutes: number };

function offsetMinutes(at: Temporal.ZonedDateTime): number {
	return at.offsetNanoseconds / 60_000_000_000;
}

/**
 * The zone's offsets across a span, split at every transition. A dialect with no zone
 * database (SQLite) buckets by adding the segment's offset and truncating.
 */
export function offsetSegments(span: Span, zone: string): OffsetSegment[] {
	const segments: OffsetSegment[] = [];
	let at = zonedAt(span.from, zone);
	while (microsOf(at) < span.to) {
		const next = at.getTimeZoneTransition("next");
		const to = next === null || microsOf(next) > span.to ? span.to : microsOf(next);
		segments.push({ from: microsOf(at), to, offsetMinutes: offsetMinutes(at) });
		at = zonedAt(to, zone);
	}
	return segments;
}

/** The first date whose first instant in `zone` is at or after `instant`, as `YYYY-MM-DD`. */
export function firstDateFrom(instant: Micros, zone: string): string {
	const date = zonedAt(instant, zone).toPlainDate();
	return (startOfDate(date, zone) < instant ? date.add({ days: 1 }) : date).toString();
}

/** The latest clock change at or before an instant, or undefined when the zone has none. */
export function lastChange(instant: Micros, zone: string): Micros | undefined {
	const change = zonedAt(instant + 1n, zone).getTimeZoneTransition("previous");
	return change === null ? undefined : microsOf(change);
}

/** The first clock change after an instant, or undefined. */
export function nextChange(instant: Micros, zone: string): Micros | undefined {
	const change = zonedAt(instant, zone).getTimeZoneTransition("next");
	return change === null ? undefined : microsOf(change);
}

/**
 * When a calendar date (`YYYY-MM-DD`) starts in a zone, in milliseconds: `startOfDate`'s first
 * instant of the day, whatever the clocks do at midnight. Undefined for text that is no date.
 */
export function dayStartMs(date: string, zone: string): number | undefined {
	const day = parseDate(date);
	return day === undefined ? undefined : Number(startOfDate(day, zone) / 1000n);
}
