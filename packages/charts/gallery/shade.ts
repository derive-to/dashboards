import { columnChart, measure, type TimeTable, timeBuckets } from "../src/index";
import type { Section } from "./page";
import { stream } from "./sample";

// Columns shaded by their value: one series, each column as strong as its value is far from
// zero, with the key of that shade under the header. A year of weeks at its best; months of
// gains and losses with a sliver, a gap and a month still running; and two years of days in a
// tile, where days share columns. Every name and number here is invented.

const signups = measure("Signups", { whole: true });
const net = measure("Net new revenue", { currency: "USD" });
const orders = measure("Orders", { whole: true });

/** A year of weekly signups: a spring campaign stands well over a quiet late summer. The last week is still running. */
function weeks(): TimeTable {
	const next = stream(71);
	const count = 52;
	const values = Array.from({ length: count }, (_v, i) => {
		const season = 620 + 480 * Math.sin(((i - 6) / count) * Math.PI * 2);
		const campaign = i > 14 && i < 22 ? 720 : 0;
		const whole = Math.max(40, Math.round(season + campaign + next() * 200));
		return i === count - 1 ? Math.round(whole * 0.4) : whole;
	});
	return {
		x: timeBuckets("2025-12-01", { grain: "week", count, running: true }),
		series: [{ key: "signups", label: "Signups", slot: 0, values, measure: signups }],
	};
}

/** Twelve months of net new revenue: gains, three losses, a month of almost nothing, one with no value, the last still running. */
function months(): TimeTable {
	const values = [4200, 9800, -3100, 120, 15_400, null, -8600, 6900, 11_200, -400, 7300, 2100];
	return {
		x: timeBuckets("2025-12-01", { grain: "month", count: values.length, running: true }),
		series: [{ key: "net", label: "Net new revenue", slot: 0, values, measure: net }],
	};
}

/** Two years of daily orders: weekdays well over weekends, and more each spring. */
function days(): TimeTable {
	const next = stream(73);
	const count = 730;
	const values = Array.from({ length: count }, (_v, i) => {
		const weekday = i % 7 < 5 ? 1 : 0.4;
		const season = 320 + 230 * Math.sin((i / 365) * Math.PI * 2 - 1);
		return Math.round((season + next() * 110) * weekday);
	});
	return {
		x: timeBuckets("2024-12-01", { grain: "day", count }),
		series: [{ key: "orders", label: "Orders", slot: 0, values, measure: orders }],
	};
}

export const shadeCards: Section["cards"] = [
	{
		title: "Columns shaded by their value",
		note: "One series, so colour is free to say how much: each column is as strong as its value is far from zero, on one hue, and none is paler than three tenths, so a short column is still seen. The key under the header gives the two ends, zero and the highest week. The week still running is drawn faint and dashed, as on any column chart, and is not shaded by a value it has not finished.",
		span: 12,
		height: 340,
		draw: (env) =>
			columnChart(
				weeks(),
				{
					title:
						"Seven weeks of the spring campaign ran near 2,000 signups; autumn weeks ran under 500",
					subtitle: "Signups by week, last 52 weeks. This week so far",
					shade: true,
				},
				env,
			),
	},
	{
		title: "Losses keep the hue",
		note: "Below zero the hue is the same: where a column stands says which side it is on, and its strength says how far from zero, so the loss in June is as deep as a gain its size. Good and bad colours are not used, since strength is amount, not judgement. March's $120 is a sliver at the least strength, May has no value and no column, and the month still running is faint.",
		span: 6,
		height: 300,
		draw: (env) =>
			columnChart(
				months(),
				{
					title: "April was the best month and June the worst",
					subtitle: "Net new revenue by month. November so far",
					shade: true,
				},
				env,
			),
	},
	{
		title: "More days than pixels",
		note: "Two years of days in a tile: neighbouring days share a column as tall as their average, which the summary and the note beside each day say, and each column is shaded by that average. The key's high end is the highest column drawn.",
		span: 6,
		height: 300,
		draw: (env) =>
			columnChart(
				days(),
				{
					title: "Orders run highest each spring",
					subtitle: "Orders by day, last two years",
					shade: true,
				},
				env,
			),
	},
];
