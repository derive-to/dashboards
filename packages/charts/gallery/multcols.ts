import { measure, multiplesChart, type TimeTable, timeBuckets } from "../src/index";
import type { Section } from "./page";
import { seriesOf, stream } from "./sample";

// Small multiples of columns: each panel draws the columns a column chart draws, standing on
// zero, on the scale the panels share. Plans by month at their best; long names, a loss, a gap, a
// month of almost nothing and a month still running, each panel on its own scale; and a year of
// days in a tile, where days share columns. Every name and number here is invented.

const subscriptions = measure("New subscriptions", { whole: true });
const netSeats = measure("Net new seats", { whole: true });
const tickets = measure("Tickets", { whole: true });

const PLANS: readonly (readonly [string, number, number])[] = [
	["Starter", 920, 0.045],
	["Team", 640, -0.02],
	["Business", 410, 0.02],
	["Enterprise", 120, 0.03],
	["Education", 90, 0.05],
	["Nonprofit", 48, 0],
];

/** New subscriptions by plan over twelve months, the last still running. Every panel wears one hue. */
function plans(): TimeTable {
	const count = 12;
	const parts = PLANS.map(([label, from, growth], i) => ({
		label,
		slot: 0,
		from,
		growth,
		noise: 0.22,
		seed: 500 + i,
		running: 0.55,
	}));
	return {
		x: timeBuckets("2025-12-01", { grain: "month", count, running: true }),
		series: seriesOf(count, parts, subscriptions),
	};
}

/** Net new seats by segment: long names, one segment that turned to losses, a month with no value and one of almost nothing. */
function segments(): TimeTable {
	const rows: readonly (readonly [string, readonly (number | null)[]])[] = [
		["Self-serve, billed monthly", [310, 280, 340, 365, 330, 390, 420, 400, 455, 470, 440, 210]],
		["Sales-led with single sign-on", [120, 140, null, 150, 170, 160, 190, 2, 210, 230, 220, 90]],
		["Partner resellers in new regions", [60, 48, 35, 22, 10, -8, -20, -34, -41, -30, -46, -18]],
		["Education", [24, 30, 28, 36, 40, 38, 44, 52, 49, 58, 61, 20]],
	];
	return {
		x: timeBuckets("2025-12-01", { grain: "month", count: 12, running: true }),
		series: rows.map(([label, values], i) => ({
			key: `segment-${String(i)}`,
			label,
			slot: 0,
			values,
			measure: netSeats,
		})),
	};
}

/** A year of daily support tickets for four regions: more on weekdays, each region with its own season. */
function regions(): TimeTable {
	const next = stream(79);
	const count = 365;
	return {
		x: timeBuckets("2025-12-01", { grain: "day", count }),
		series: ["North", "South", "East", "West"].map((label, s) => ({
			key: label,
			label,
			slot: 0,
			measure: tickets,
			values: Array.from({ length: count }, (_v, i) => {
				const weekday = i % 7 < 5 ? 1 : 0.5;
				const season = 90 + 30 * s + 55 * Math.sin(i / 42 + s * 1.3);
				return Math.round(season * weekday * (0.8 + next() * 0.4));
			}),
		})),
	};
}

export const multcolsCards: Section["cards"] = [
	{
		title: "Small multiples of columns",
		note: "Asked for columns, each panel draws the columns a column chart draws: standing on zero, which is always on the scale, one colour for every panel, and the month still running faint with so far beside its value. Columns say amount where lines say level, and on one shared scale Starter's size against Nonprofit's reads at a glance. Only the left column names the values, and only the lowest panels name the time.",
		span: 12,
		height: 400,
		draw: (env) =>
			multiplesChart(
				plans(),
				{
					title: "Starter is the largest plan in every month, and still growing",
					subtitle: "New subscriptions by plan and month, last 12 months. November so far",
					shape: "columns",
					across: 3,
				},
				env,
			),
	},
	{
		title: "Each panel on its own scale, with a loss",
		note: "The same marks with shared: false, so each panel's shape shows and the summary says heights cannot be compared. Resellers turned to losses, which hang below their panel's zero line; the sales-led segment has a month with no value, which is a gap, and a month of two seats, which is a sliver and not nothing. The names are too long to share a line with their values, so every panel sets its value under its name.",
		span: 6,
		height: 380,
		draw: (env) =>
			multiplesChart(
				segments(),
				{
					title: "Resellers have lost seats since May",
					subtitle: "Net new seats by segment and month. November so far",
					shape: "columns",
					shared: false,
				},
				env,
			),
	},
	{
		title: "More days than pixels, in every panel",
		note: "A year of days in four small panels: neighbouring days share a column as tall as their average, the same way in every panel, and the scale reaches the columns as drawn. The summary, and the note beside each day a pointer finds, say that a column is an average.",
		span: 6,
		height: 380,
		draw: (env) =>
			multiplesChart(
				regions(),
				{
					title: "Each region's tickets rise and fall on its own calendar",
					subtitle: "Support tickets by region and day, last 365 days",
					shape: "columns",
				},
				env,
			),
	},
];
