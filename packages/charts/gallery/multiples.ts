import {
	histogramChart,
	type Measure,
	measure,
	multiplesChart,
	type TimeTable,
	timeBuckets,
} from "../src/index";
import { multcolsCards } from "./multcols";
import type { Section } from "./page";
import { quantile, seriesOf, skewed } from "./sample";

// Small multiples and histograms: many series side by side on one scale, and how one measure's
// values are spread, with what they are read against marked on them.

const users = measure("Weekly active users", { whole: true });
const engineers = measure("Engineers", { whole: true });
const usd = measure("Deal size", { currency: "USD" });

/** Milliseconds, as an axis and a tooltip say them. */
const ms: Measure = {
	label: "Response time",
	tick: (value) => `${new Intl.NumberFormat("en-US").format(value)} ms`,
	text: (value) =>
		`${new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(value)} ms`,
};

const REGIONS: readonly (readonly [string, number, number])[] = [
	["North America", 48_000, 0.012],
	["Western Europe", 21_000, 0.01],
	["UK and Ireland", 12_500, 0.006],
	["Nordics", 6800, 0.018],
	["Latin America", 9400, -0.035],
	["India", 7200, 0.03],
	["Southeast Asia", 5600, 0.022],
	["Japan", 4900, 0.004],
	["Australia and NZ", 4300, 0.008],
];

/** Weekly active users by region, the last week still running. Every panel wears one hue. */
function regions(): TimeTable {
	const count = 16;
	const x = timeBuckets("2026-07-27", { grain: "week", count, running: true });
	const parts = REGIONS.map(([label, from, growth], i) => ({
		label,
		slot: 0,
		from,
		growth,
		noise: 0.06,
		seed: 200 + i,
		running: 0.9,
	}));
	return { x, series: seriesOf(count, parts, users) };
}

/**
 * Each team's size and how fast it grows a month, with no wobble: a walk rounds to whole
 * people, so a team moves a whole engineer at a time (Platform 8 to 14, Mobile 6 to 4).
 */
const TEAMS: readonly (readonly [string, number, number])[] = [
	["Platform", 8, 0.045],
	["Payments", 5, 0.04],
	["Mobile", 6, -0.035],
	["Data", 3, 0.06],
	["Support tools", 4, 0],
	["Growth", 2, 0.11],
];

/** Engineers on each team at each month's end, over the last twelve months. */
function teams(): TimeTable {
	const count = 12;
	const x = timeBuckets("2025-11-01", { grain: "month", count });
	const parts = TEAMS.map(([label, from, growth], i) => ({
		label,
		slot: 0,
		from,
		growth,
		noise: 0,
		seed: 400 + i,
	}));
	return { x, series: seriesOf(count, parts, engineers) };
}

const TIMES = skewed(1200, { middle: 240, spread: 0.55, seed: 301 });
const DEALS = skewed(420, { middle: 14_000, spread: 0.7, seed: 302 }).map(
	(v) => Math.round(v / 100) * 100,
);

export const multiples: Section = {
	title: "Small multiples and histograms",
	lead: "Many series are easier to compare in small panels on one scale than as a tangle of lines on one plot. A histogram shows how one measure's values are spread, with a median or a goal marked on it.",
	cards: [
		{
			title: "One scale for every panel",
			note: "Each region gets its own small panel, all in one colour and on one value axis, so North America's size reads at a glance. Only the left column names the values, and only a panel with no panel under it names the time. A dashed line in every panel marks the 10,000 goal.",
			span: 12,
			height: 400,
			draw: (env) =>
				multiplesChart(
					regions(),
					{
						title: "North America is more than twice the next region; Latin America is shrinking",
						subtitle: "Weekly active users by region, last 16 weeks. This week so far",
						references: [{ label: "Goal", value: 10_000 }],
					},
					env,
				),
		},
		{
			title: "Each panel on its own scale",
			note: "The same data with shared: false. Every panel names its own ticks and the summary says heights cannot be compared, so the shapes show and the sizes do not.",
			span: 12,
			height: 400,
			draw: (env) =>
				multiplesChart(
					regions(),
					{
						title: "On their own scales, Latin America falls steadily and the UK slips",
						subtitle: "Weekly active users by region, each panel scaled to itself",
						shared: false,
						curve: "smooth",
					},
					env,
				),
		},
		{
			title: "Counts that move in whole steps",
			note: "Headcount changes a whole person at a time, so each panel is drawn as a step: it holds level through the month and moves on the month it changed, never sliding through a half an engineer. Three panels a row and one scale, so Platform's size against Growth's reads at a glance.",
			span: 12,
			height: 360,
			draw: (env) =>
				multiplesChart(
					teams(),
					{
						title: "Platform and Growth hired all year; Mobile shrank by two",
						subtitle: "Engineers by team at each month's end",
						curve: "step",
						across: 3,
					},
					env,
				),
		},
		{
			title: "A long tail, marked",
			note: "Bins sit on round edges and bars touch. The median and the 95th percentile are dashed grey lines named at their tops, on the side with more room.",
			span: 12,
			height: 320,
			draw: (env) =>
				histogramChart(
					TIMES,
					{
						title: "Nearly one request in ten takes over half a second",
						subtitle: "API response times, last hour",
						measure: ms,
						references: [
							{ label: "Median", value: quantile(TIMES, 0.5) },
							{ label: "95th percentile", value: quantile(TIMES, 0.95) },
						],
					},
					env,
				),
		},
		{
			title: "A range in focus",
			note: "The bars the highlighted range overlaps keep their colour and the rest are grey context. The summary says what share of deals those bars hold, and where their edges are.",
			span: 6,
			height: 320,
			draw: (env) =>
				histogramChart(
					DEALS,
					{
						title: "Most new deals land between $5K and $25K",
						subtitle: "Size of deals closed this year",
						measure: usd,
						highlight: [5000, 25_000],
					},
					env,
				),
		},
		{
			title: "Fewer bins, when asked",
			note: "The same deals with bins: 8. The chart cuts about as many bins as asked, on round edges: eight of $20K each. The shape reads coarser, and each bar holds more of the deals.",
			span: 6,
			height: 320,
			draw: (env) =>
				histogramChart(
					DEALS,
					{
						title: "Two deals in three are under $20K",
						subtitle: "Size of deals closed this year, in eight bins",
						measure: usd,
						bins: 8,
					},
					env,
				),
		},
		...multcolsCards,
	],
};
