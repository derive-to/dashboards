import { calendarChart, measure, type TimeTable, timeBuckets } from "../src/index";
import type { Section } from "./page";
import { stream } from "./sample";

// Calendars: which days were busy. Signups by day over a quarter (a block for each month) and
// over a year (a column for each week), with days of zero, days with no value and a day still
// running among them. Every number here is invented.

const signups = measure("Signups", { whole: true });

/** How a run of days is made: its seed, the days with no value by their place, and whether the last is still running. */
type Days = { seed: number; none?: readonly number[]; running?: boolean };

/**
 * Signups by day from a date: busy on weekdays and quiet at weekends, some weekend days with
 * none at all, a slow rise over the run, and a spike now and then.
 */
function daily(from: string, count: number, how: Days): TimeTable {
	const next = stream(how.seed);
	const first = new Date(`${from}T00:00:00Z`).getUTCDay();
	const values = Array.from({ length: count }, (_v, day) => {
		const weekday = (first + day) % 7;
		const weekend = weekday === 0 || weekday === 6;
		const level = (weekend ? 7 : 60) * (1 + day / (count * 1.5));
		const spike = next() > 0.97 ? 2.2 : 1;
		const value = Math.round(level * (0.55 + next() * 0.9) * spike);
		const quiet = weekend && next() > 0.6;
		if (how.none?.includes(day) === true) return null;
		return quiet ? 0 : value;
	});
	return {
		x: timeBuckets(from, { grain: "day", count, running: how.running === true }),
		series: [{ key: "signups", label: "Signups", values, measure: signups }],
	};
}

/** March to May 2026, three days in April with no value, the last day still running. */
const quarter = daily("2026-03-01", 92, { seed: 5, none: [40, 41, 42], running: true });
/** All of 2026, three days with no value. */
const year = daily("2026-01-01", 365, { seed: 11, none: [100, 101, 200] });

export const calendarCards: Section["cards"] = [
	{
		title: "A quarter, a block for each month",
		note: "Seven days across, from Monday, with each day's number in its square. Weekdays are deep and weekends pale. A weekend day with no signups is the palest square and still has its edge; the three days in April with no value are a dashed edge and no fill, which the key names. The last day is still running: its shade is true, its edge is dashed in ink, and it is never the busiest day, which is outlined.",
		span: 8,
		height: 330,
		draw: (env) =>
			calendarChart(
				quarter,
				{ title: "Signups are a weekday habit", subtitle: "New accounts by day, March to May" },
				env,
			),
	},
	{
		title: "A year in a narrow tile",
		note: "One strip of weeks would leave the squares too small here, so the year is cut into two bands, each still a column a week. The first month carries the year, and the name after it gives way.",
		span: 4,
		height: 330,
		draw: (env) =>
			calendarChart(year, { title: "Signups by day", subtitle: "New accounts in 2026" }, env),
	},
	{
		title: "A year, a column for each week",
		note: "Past three months a calendar is a column for each week and a row for each weekday, with the months named along the top. The span of days picks the arrangement, never the box, so a tile keeps its shape as it is resized. The key under the title gives the range the shades run between: from zero, since signups add up.",
		span: 12,
		height: 250,
		draw: (env) =>
			calendarChart(
				year,
				{ title: "Signups grew through the year", subtitle: "New accounts by day in 2026" },
				env,
			),
	},
];
