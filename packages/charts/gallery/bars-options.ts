import { type BarRow, barChart, type Measure, measure, type Value } from "../src/index";
import type { Section } from "./page";

// Ranked bars read three more ways: each row against a goal of its own, and against a limit to
// stay under; packed close with each name inside its bar; and all around one level. Every name
// and number here is invented.

/** Signups by region against each region's target: a goal to reach. */
const SIGNUPS: readonly BarRow<Value>[] = [
	{ label: "North", value: 1420, against: 1200 },
	{ label: "West", value: 1180, against: 1250 },
	{ label: "Central", value: 960, against: 900 },
	{ label: "South", value: 870, against: 1100 },
	{ label: "East", value: 760, against: 1000 },
	{ label: "Islands", value: 410, against: 400 },
	{ label: "Partners", value: 380 },
];

/** Spend by team this quarter against each team's budget: a limit to stay under. */
const SPEND: readonly BarRow<Value>[] = [
	{ label: "Infrastructure", value: 184_000, against: 170_000 },
	{ label: "Marketing", value: 142_000, against: 160_000 },
	{ label: "Sales", value: 121_000, against: 125_000 },
	{ label: "Support", value: 64_000, against: 80_000 },
	{ label: "Design", value: 41_000, against: 38_000 },
	{ label: "Finance", value: null, against: 30_000 },
];

/** Visits by page: long paths, many rows, and one page far below the rest. */
const PAGES: readonly BarRow<Value>[] = [
	{ label: "/pricing", value: 48_210 },
	{ label: "/", value: 41_930 },
	{ label: "/docs/getting-started", value: 22_604 },
	{ label: "/blog/how-we-cut-onboarding-time-in-half", value: 18_377 },
	{ label: "/signup", value: 15_120 },
	{ label: "/docs/api/authentication", value: 9_811 },
	{ label: "/changelog", value: 7_402 },
	{ label: "/careers", value: 4_266 },
	{ label: "/docs/api/webhooks/retries-and-ordering", value: 3_150 },
	{ label: "/legal/privacy", value: 1_092 },
	{ label: "/status", value: 220 },
	{ label: "/press", value: null },
];

/** Conversion by region, read around the rate of all regions together. */
const CONVERSION: readonly BarRow<Value>[] = [
	{ label: "North", value: 0.152 },
	{ label: "Western Europe", value: 0.141 },
	{ label: "Central", value: 0.134 },
	{ label: "Nordics", value: 0.12 },
	{ label: "South", value: 0.108 },
	{ label: "Asia Pacific", value: 0.101 },
	{ label: "East", value: 0.093 },
	{ label: "Latin America", value: null },
];

/** First response time by team, in hours, read around the plan: lower is better. */
const RESPONSE: readonly BarRow<Value>[] = [
	{ label: "Billing", value: 3.1 },
	{ label: "Onboarding", value: 2.8 },
	{ label: "Technical", value: 2.6 },
	{ label: "Enterprise", value: 2.2 },
	{ label: "Self-serve", value: 1.9 },
];

/** Hours, to a tenth: a response time, better when it is shorter. */
const hours: Measure = {
	label: "First response time",
	tick: (v) => `${String(Math.round(v * 10) / 10)}h`,
	text: (v) => `${v.toFixed(1)}h`,
	better: "down",
};

/** How a share's difference is written: points to a tenth, with no sign (the chart adds it). */
const inPoints = (size: number) => `${(size * 100).toFixed(1)} pts`;

export const barOptionsCards: Section["cards"] = [
	{
		title: "Each row against a goal",
		note: "The pale band runs from zero to each region's target, and the thinner bar over it is the result. A bar short of its band has not got there; one past its tick has. The gap after each number is a percent of the target, green or red because more signups is better. Partners has no target: no band, no gap.",
		span: 7,
		height: 340,
		draw: (env) =>
			barChart(
				SIGNUPS,
				{
					title: "Three of six regions reached target",
					subtitle: "Signups this quarter against each region's target",
					measure: measure("Signups", { better: "up" }),
					goal: true,
					againstLabel: "Target",
				},
				env,
			),
	},
	{
		title: "A limit to stay under",
		note: "Less spend is better, so each budget is a limit, not a goal: an empty band would read as behind, so there is none, and the tick alone marks it. The gap is red where a team went over. Finance has a budget and no spend yet: its row is named and draws nothing.",
		span: 5,
		height: 340,
		draw: (env) =>
			barChart(
				SPEND,
				{
					title: "Two teams are over budget",
					subtitle: "Spend this quarter against budget",
					measure: measure("Spend", { currency: "USD", better: "down" }),
					goal: true,
					againstLabel: "Budget",
				},
				env,
			),
	},
	{
		title: "Names inside the bars",
		note: "In a narrow tile a column of names would take a third of the width. Here each name sits inside its pale bar and runs on past a short one; only a name that would reach the numbers is cut. Rows are as low as a row may be, so about twice as many fit, and the rest are counted under them.",
		span: 4,
		height: 340,
		draw: (env) =>
			barChart(
				PAGES,
				{
					title: "Top pages",
					subtitle: "Visits in the last 30 days",
					measure: measure("Visits"),
					names: "inside",
				},
				env,
			),
	},
	{
		title: "Around one level",
		note: "Each bar starts at the rate of all regions together and runs to its own, so the axis counts in points from that line, not from zero. More conversion is better: above is green, below is red, and each bar's end carries its signed difference. Nordics is exactly on the line: a hairline, grey, on neither side. Latin America has no data yet.",
		span: 6,
		height: 340,
		draw: (env) =>
			barChart(
				CONVERSION,
				{
					title: "Three regions convert above the average",
					subtitle: "Trial to paid, against all regions together",
					measure: measure("Conversion", { percent: true, better: "up" }),
					around: { value: 0.12, label: "All regions" },
					points: inPoints,
				},
				env,
			),
	},
	{
		title: "Around a plan, all on one side",
		note: "Every team is slower than the plan of 1.5 hours, and shorter is better, so every bar is red and runs right. The axis still keeps room on the left of the line, so the plan reads as a line in the middle and not as the floor the bars stand on.",
		span: 6,
		height: 340,
		draw: (env) =>
			barChart(
				RESPONSE,
				{
					title: "Every team is slower than plan",
					subtitle: "Median first response time this week",
					measure: hours,
					around: { value: 1.5, label: "Plan" },
				},
				env,
			),
	},
];
