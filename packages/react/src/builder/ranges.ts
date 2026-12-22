import type { DateRange, Grain, RelativeRange } from "@derive-to/dashboards-core";

/** The quick ranges, each with the grain it reads best at. */
export const RANGES: readonly { range: RelativeRange; grain: Grain }[] = [
	{ range: { last: 7, unit: "day", includeCurrent: true }, grain: "day" },
	{ range: { last: 30, unit: "day", includeCurrent: true }, grain: "day" },
	{ range: { last: 90, unit: "day", includeCurrent: true }, grain: "week" },
	{ range: { last: 12, unit: "month", includeCurrent: true }, grain: "month" },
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
