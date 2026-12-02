import { parseTextTime, type TileAnswer } from "@derive-to/dashboards-core";

// Whether the period an answer is compared with is the one just before its own, and how long
// that is: what lets the line under a headline number say "in the 13 weeks before". A period
// that is anything else (the same weeks a year back, a day read against a week) is not named.

const DAY_MICROS = 86_400_000_000;

type Ends = { from: bigint; to: bigint };

/** Whole days between two instants, to the nearest: a clock change shifts an end by an hour, not a day. */
const daysBetween = (from: bigint, to: bigint) => Math.round(Number(to - from) / DAY_MICROS);

/** How long a span is, in days and parts of one. */
const daysIn = (from: bigint, to: bigint) => Number(to - from) / DAY_MICROS;

/** A range's two ends as instants; none when there is no range, or an end is not a time. */
function endsOf(range: { from: string; to: string } | undefined): Ends | undefined {
	const [from, to] = [range?.from, range?.to].map((text) => parseTextTime(text ?? ""));
	return from === undefined || to === undefined ? undefined : { from, to };
}

/** A month's days, at their fewest and their most. */
const MONTH = { least: 28, most: 31 };

/** How far a clock change moves the end of a day: an hour, in a few places two. */
const CLOCK_SLACK = 1 / 12;

const near = (a: number, b: number) => Math.abs(a - b) <= CLOCK_SLACK;

/** Whether a span is as long as a month is, give or take a clock change. */
const monthLong = (days: number) =>
	days >= MONTH.least - CLOCK_SLACK && days <= MONTH.most + CLOCK_SLACK;

/**
 * Whether a period is the one just before another, `days` between their starts. It is the
 * answer's own period moved back that many whole days: it ends where the answer starts, or,
 * for an answer that runs to now and so stops partway through its last day, as far short of
 * there as the answer is short of whole days (yesterday up to this hour, against today so
 * far). A period that only stops short of an answer that is whole is not it. Nor is one of
 * another length: four days are not the period just before a single day, nor 91 days the one
 * before 92. A month is the one exception: the month before it is a month too, of up to three
 * days more or fewer, and ends where it starts.
 */
function justBefore(before: Ends, own: Ends, days: number): boolean {
	const gap = daysIn(before.to, own.from);
	const long = daysIn(own.from, own.to);
	if (gap >= 0 && gap < 1 && near(gap, days - long)) return true;
	return near(gap, 0) && monthLong(days) && monthLong(long);
}

/**
 * How long the period before is, in days, when it is the one just before the answer's own
 * (`justBefore`): "in the 13 weeks before". None for the same period a year before, which is
 * not before in that sense, and none where a range is not known.
 */
export function daysBefore(answer: TileAnswer): number | undefined {
	return daysInPrevious(answer.compare?.range, answer.receipt?.range);
}

export function daysInPrevious(
	previous?: { from: string; to: string },
	current?: { from: string; to: string },
) {
	const before = endsOf(previous);
	const own = endsOf(current);
	if (before === undefined || own === undefined) return;
	const days = daysBetween(before.from, own.from);
	return days > 0 && justBefore(before, own, days) ? days : undefined;
}
