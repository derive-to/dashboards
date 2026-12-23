import type { DateRange, Grain, RelativeRange } from "@derive-to/dashboards-core";

/** The quick ranges, each with the grain it reads best at. */
export const RANGES: readonly { range: RelativeRange; grain: Grain }[] = [
	{ range: { last: 7, unit: "day", includeCurrent: true }, grain: "day" },
	{ range: { last: 30, unit: "day", includeCurrent: true }, grain: "day" },
	{ range: { last: 90, unit: "day", includeCurrent: true }, grain: "week" },
	{ range: { last: 12, unit: "month", includeCurrent: true }, grain: "month" },
];

export const GRAINS: readonly Grain[] = [
	"minute",
	"hour",
	"day",
	"week",
	"month",
	"quarter",
	"year",
];

/** A unit in days, near enough to tell a week of buckets from a year of them. */
const DAYS: Record<Grain, number> = {
	minute: 1 / 1440,
	hour: 1 / 24,
	day: 1,
	week: 7,
	month: 30,
	quarter: 90,
	year: 360,
};

const DAY_MS = 86_400_000;

/** How many days a range spans, near enough to choose a grain by. */
function daysOf(range: DateRange): number {
	if ("last" in range) return range.last * DAYS[range.unit];
	return (Date.parse(range.to) - Date.parse(range.from)) / DAY_MS;
}

/** The most buckets a widget is drawn in: every minute of a day the clocks go back on. */
const MOST_BUCKETS = 1500;

/** Whether a grain cuts a range into more buckets than are drawn: minutes over a month. */
const tooFine = (range: DateRange, grain: Grain) => daysOf(range) / DAYS[grain] > MOST_BUCKETS;

/** The grains a range may be drawn by, finest first, and the one it is drawn by now. */
export const grainsOf = (range: DateRange, now: Grain | undefined): readonly Grain[] =>
	GRAINS.filter((grain) => grain === now || !tooFine(range, grain));

/** The longest range, in days, each grain is the best reading of; a year reads anything longer. */
const UP_TO: readonly (readonly [number, Grain])[] = [
	[1 / 24, "minute"],
	[2, "hour"],
	[45, "day"],
	[200, "week"],
	[1100, "month"],
	[3700, "quarter"],
];

/**
 * The grain a range reads best at when it is first drawn over time: the finest that draws a
 * few dozen buckets at most. A quick range's own grain (`RANGES`) is what this gives for it.
 */
export function grainFor(range: DateRange): Grain {
	const days = daysOf(range);
	return UP_TO.find(([most]) => days <= most)?.[1] ?? "year";
}

/** The grain a new range keeps: the one it had, or the one it reads best at when that is too fine. */
export const grainKept = (range: DateRange, grain: Grain): Grain =>
	tooFine(range, grain) ? grainFor(range) : grain;
