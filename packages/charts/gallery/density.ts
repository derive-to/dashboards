import {
	densityChart,
	type Measure,
	measure,
	type SwarmPoint,
	swarmChart,
	type Value,
} from "../src/index";
import type { Section } from "./page";
import { skewed, stream } from "./sample";

// How values are spread, group by group: deal size for won and lost deals overlaid, response
// time for two teams with a third too small for a curve, every ticket by team as a swarm with
// each row's curve over its dots, and a hard case where a few huge orders squeeze most of the
// values into one band. Every name and number here is invented.

const usd = measure("Deal size", { currency: "USD" });
const orders = measure("Order value", { currency: "USD" });
const hours: Measure = {
	label: "Hours to first response",
	tick: (v) => `${String(Math.round(v))}h`,
	text: (v) => `${v.toFixed(1)}h`,
	better: "down",
};
const resolve: Measure = { ...hours, label: "Hours to resolve" };

/** Points of one group from some values, keyed by the group. */
const pointsOf = (group: string, values: readonly number[]): SwarmPoint<Value>[] =>
	values.map((value, i) => ({
		key: `${group}-${String(i)}`,
		label: `${group} ${String(i + 1)}`,
		value,
		group,
	}));

/** Deals won run larger than deals lost; three lost deals have no size yet. */
const DEALS: SwarmPoint<Value>[] = [
	...pointsOf("Won", skewed(412, { middle: 8400, spread: 0.55, seed: 41 })),
	...pointsOf("Lost", skewed(188, { middle: 5100, spread: 0.7, seed: 43 })).map((point, i) =>
		i % 61 === 7 ? { ...point, value: null } : point,
	),
];

/** Two teams' response times, one bunched and one with a long tail, and a new team of eight. */
const RESPONSE: SwarmPoint<Value>[] = [
	...pointsOf(
		"Support desk",
		skewed(260, { middle: 40, spread: 0.45, seed: 71 }).map((tenths) => tenths / 10),
	),
	...pointsOf(
		"Partner success team in Western Europe",
		skewed(140, { middle: 70, spread: 0.8, seed: 73 }).map((tenths) => Math.min(480, tenths) / 10),
	),
	...pointsOf("Pilot", [3.1, 4.4, 5.2, 6.8, 2.9, 9.5, 4.1, 7.7]),
];

/** Tickets by team, more of them than a tile shows one a dot, and one team too small for a curve. */
const TEAMS = [
	{ group: "Billing", count: 220, middle: 3.2, spread: 0.6 },
	{ group: "Integrations", count: 340, middle: 9, spread: 0.55 },
	{ group: "Onboarding", count: 160, middle: 5, spread: 0.45 },
	{ group: "Platform", count: 280, middle: 14, spread: 0.5 },
	{ group: "Security", count: 18, middle: 7, spread: 0.7 },
];

const TICKETS: SwarmPoint<Value>[] = TEAMS.flatMap((team, t) =>
	skewed(team.count, { middle: team.middle * 10, spread: team.spread, seed: 131 + t * 7 }).map(
		(tenths, i) => ({
			key: `${team.group}-${String(i)}`,
			label: `#${String(5100 + t * 400 + i)}`,
			value: Math.min(48, tenths / 10),
			group: team.group,
		}),
	),
);

/** Orders before and after a change, a few of them a hundred times the rest. */
function ordersOf(group: string, seed: number): SwarmPoint<Value>[] {
	const next = stream(seed);
	return pointsOf(
		group,
		Array.from({ length: 300 }, () =>
			next() < 0.02 ? Math.round(20_000 + next() * 60_000) : Math.round(40 + next() * 160),
		),
	);
}

const ORDERS = [...ordersOf("Before", 7), ...ordersOf("After", 9)];

export const densityCards: Section["cards"] = [
	{
		title: "Two spreads, one over the other",
		note: "Each group's curve runs through its share of its own deals in each band, so 185 lost deals with known amounts compare with 412 won deals by shape. Pointing at a band says each group's share and how many deals that is: the curve is drawn from those very numbers. The dashed lines are the medians. Nothing is numbered up the side.",
		span: 8,
		height: 320,
		draw: (env) =>
			densityChart(
				DEALS,
				{
					title: "Deals we win run larger",
					subtitle: "Deal size of closed deals this year",
					measure: usd,
				},
				env,
			),
	},
	{
		title: "A cut-off, a long name, and a group too small",
		note: "Lower is better here, and the cut-off at eight hours is drawn upright. The second team's long name is cut the same way in the legend and over its median. The pilot team has eight tickets: too few for a curve, so only its median is drawn, and the line under the chart says why.",
		span: 4,
		height: 320,
		draw: (env) =>
			densityChart(
				RESPONSE,
				{
					title: "First response",
					measure: hours,
					references: [{ value: 8, label: "Target" }],
				},
				env,
			),
	},
	{
		title: "A curve over every row of a swarm",
		note: "With curve: true, each team's row has its spread drawn over its dots, on bands every row shares. Each curve is scaled to its own peak, so a small team is not flattened by a large one; the summary says so. With more tickets than dots, the curve is what carries the shape. Security has eighteen tickets and no curve.",
		span: 7,
		height: 360,
		draw: (env) =>
			swarmChart(
				TICKETS,
				{
					title: "Platform tickets have the longest median resolution time",
					subtitle: "Hours to resolve, every ticket this quarter",
					measure: resolve,
					colors: "group",
					curve: true,
				},
				env,
			),
	},
	{
		title: "Most of the values in one band",
		note: "A few orders are a hundred times the rest, so nearly every order falls in the first band and the curves are a spike and a flat line. The chart says so beside the picture and in its summary, rather than showing a shape that is not there.",
		span: 5,
		height: 300,
		draw: (env) =>
			densityChart(
				ORDERS,
				{
					title: "Order value, before and after",
					measure: orders,
				},
				env,
			),
	},
];
