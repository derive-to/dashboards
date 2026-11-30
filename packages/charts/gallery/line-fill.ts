import { lineChart, measure, type TimeTable, timeBuckets } from "../src/index";
import type { Section } from "./page";
import { seriesOf, stream, walk } from "./sample";

// A line chart that fills: the space between a series and its own period before, the space
// between two series, and one line read around a level, at its best and at a hard case (days
// missing, a value on the level, a long name, a period still running). Every number is invented.

const revenue = measure("Revenue", { currency: "USD", better: "up" });
const accounts = measure("Accounts", { whole: true });
const net = measure("Net new revenue", { currency: "USD", better: "up" });
const churn = measure("Churn", { percent: true, better: "down" });

/** Monthly revenue this year against last: behind for two months, ahead since; December is still running. */
function againstLastYear(): TimeTable {
	const [now] = seriesOf(
		12,
		[
			{
				label: "Revenue",
				slot: 0,
				from: 41_500,
				growth: 0.028,
				noise: 0.07,
				seed: 11,
				running: 0.6,
			},
		],
		revenue,
	);
	const before = walk(12, { from: 43_800, growth: 0.012, noise: 0.05, seed: 29 });
	return {
		x: timeBuckets("2026-01-01", { grain: "month", count: 12, running: true }),
		series: now === undefined ? [] : [{ ...now, previous: before }],
	};
}

/** Weekly accounts won and lost over half a year: losses first overtake wins the week of August 31. */
const wonAndLost = (): TimeTable => ({
	x: timeBuckets("2026-06-01", { grain: "week", count: 26 }),
	series: seriesOf(
		26,
		[
			{ label: "Won", slot: 0, from: 318, growth: 0.004, noise: 0.2, seed: 21 },
			{ label: "Lost", slot: 1, from: 262, growth: 0.016, noise: 0.18, seed: 33 },
		],
		accounts,
	),
});

/** Monthly net new revenue over a year and a half: above break-even, six months below it, and back. */
function netNew(): TimeTable {
	const next = stream(44);
	const values = Array.from({ length: 18 }, (_v, i) =>
		Math.round(9000 * Math.sin(i / 2.1) + (next() - 0.45) * 8000),
	);
	return {
		x: timeBuckets("2025-07-01", { grain: "month", count: 18, running: true }),
		series: [{ key: "net", label: "Net new revenue", slot: 0, measure: net, values }],
	};
}

/** Daily churn over a month: three days with no data, one day exactly on the target, today still running. */
function dailyChurn(): TimeTable {
	const next = stream(7);
	const values = Array.from({ length: 30 }, (_v, i): number | null =>
		i === 9 || i === 10 || i === 17
			? null
			: 0.031 + Math.sin(i / 3) * 0.012 + (next() - 0.5) * 0.008,
	);
	return {
		x: timeBuckets("2026-11-01", { grain: "day", count: 30, running: true }),
		series: [
			{
				key: "churn",
				label: "Churn",
				slot: 0,
				measure: churn,
				values: values.map((v, i) => (i === 13 ? 0.03 : v)),
			},
		],
	};
}

export const lineFillCards: Section["cards"] = [
	{
		title: "The gap to the period before, filled",
		note: "One series against its own last year, the dotted line. The space between the two is filled where both months are whole: green where this year is ahead, red where it is behind, since more revenue is better, and cut where the two lines cross. December is still running, so its step is dotted and nothing is filled or counted there.",
		span: 7,
		height: 340,
		draw: (env) =>
			lineChart(
				againstLastYear(),
				{
					title: "Revenue has run ahead of last year since March",
					subtitle: "Monthly revenue against the same month a year before",
					between: ["Revenue"],
				},
				env,
			),
	},
	{
		title: "Two peers, the gap in the colour on top",
		note: "Between two series there is no better one, so the fill takes the colour of whichever line is on top and is never green or red. The lines run straight from value to value, so the fill ends exactly where they cross.",
		span: 5,
		height: 340,
		draw: (env) =>
			lineChart(
				wonAndLost(),
				{
					title: "Losses overtook wins the week of August 31",
					subtitle: "Accounts won and lost, weekly",
					between: ["Won", "Lost"],
				},
				env,
			),
	},
	{
		title: "One line read around a level",
		note: "The level is a named line, always on the axis. The fill runs from the line to the level and fades to nothing there. The measure says more is better, so the line and its fill are green above break-even and red below, cut where the line crosses it. The month still running is drawn in the chart's own colour: it is not judged.",
		span: 7,
		height: 340,
		draw: (env) =>
			lineChart(
				netNew(),
				{
					title: "Net new revenue spent February to July below break-even",
					subtitle: "Monthly, new and expansion less churn and contraction",
					around: { value: 0, label: "Break-even" },
				},
				env,
			),
	},
	{
		title: "A hard case, at a tile's size",
		note: "Churn is better lower, so below the target is the green side. Three days have no data: the line and the fill stop there and nothing is drawn across. One day sits exactly on the target and is counted on neither side. The level's name is long: where it does not fit it is cut, and its value is kept whole. A pointer reads each day's difference from the target in points, with its sign.",
		span: 5,
		height: 300,
		draw: (env) =>
			lineChart(
				dailyChurn(),
				{
					title: "Churn against its target, with days missing",
					subtitle: "Daily, November",
					around: { value: 0.03, label: "The target agreed for the second half of the year" },
					points: (size) => `${(size * 100).toFixed(1)} pts`,
				},
				env,
			),
	},
];
