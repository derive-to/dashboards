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

/** From this many days a period is about a month, and may differ from the one after it by a month's days. */
const MONTH = 28;

/** How far two periods of about a month may differ in length and still be one after the other: a month is 28 to 31 days. */
const MONTH_SLACK = 3;

/** How far a clock change moves the end of a day: an hour, in a few places two. */
const CLOCK_SLACK = 1 / 12;

const near = (a: number, b: number) => Math.abs(a - b) <= CLOCK_SLACK;

/**
 * Whether a period is the one just before another, `days` between their starts. It is the
 * answer's own period moved back that many whole days: it ends where the answer starts, or,
 * for an answer that runs to now and so stops partway through its last day, as far short of
 * there as the answer is short of whole days (yesterday up to this hour, against today so
 * far). A period that only stops short of an answer that is whole is not it. Nor is one of
 * another length: four days are not the period just before a single day. A month is the one
 * exception, since the month before it may be up to three days longer or shorter.
 */
function justBefore(before: Ends, own: Ends, days: number): boolean {
	const gap = daysIn(before.to, own.from);
	const under = days - daysIn(own.from, own.to);
	if (gap >= 0 && gap < 1 && near(gap, under)) return true;
	return days >= MONTH && near(gap, 0) && Math.abs(under) <= MONTH_SLACK;
}

/**
 * How long the period before is, in days, when it is the one just before the answer's own
 * (`justBefore`): "in the 13 weeks before". None for the same period a year before, which is
 * not before in that sense, and none where a range is not known.
 */
export function daysBefore(answer: TileAnswer): number | undefined {
	const before = endsOf(answer.compare?.range);
	const own = before === undefined ? undefined : endsOf(answer.receipt.range);
	if (before === undefined || own === undefined) return undefined;
	const days = daysBetween(before.from, own.from);
	return days > 0 && justBefore(before, own, days) ? days : undefined;
}
