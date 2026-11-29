import {
	type ChordData,
	chordChart,
	loomChart,
	measure,
	progressChart,
	type Value,
} from "../src/index";
import type { Section } from "./page";

// Rings: customers moving among plans in a quarter as a chord, tickets handed among many teams
// with long names and a missing count as a crowded chord, where last year's customers are this
// year as a loom, trials from their sources to their outcomes as a loom whose sides share nothing,
// and two progress rings, one short of its goal and one past a limit. Every name and number here
// is invented.

const customers = measure("Customers", { whole: true });

const PLANS = ["Free", "Starter", "Team", "Business", "Enterprise"];

/** How many customers on each plan last quarter were on each plan this quarter, row by row. */
const QUARTER: readonly (readonly number[])[] = [
	[4100, 270, 80, 6, 0],
	[120, 2300, 310, 40, 4],
	[50, 30, 1400, 130, 22],
	[3, 15, 90, 480, 70],
	[0, 0, 8, 30, 130],
];

/** The quarter's moves as links, those that stayed among them. */
const MOVES: ChordData<Value> = {
	links: PLANS.flatMap((from, i) =>
		PLANS.flatMap((to, j) => {
			const value = QUARTER[i]?.[j] ?? 0;
			return value > 0 ? [{ from, to, value }] : [];
		}),
	),
	nodes: PLANS.map((key) => ({ key })),
};

/** How many customers on each plan last year are on each plan this year. */
const YEAR: ChordData<Value> = {
	links: PLANS.flatMap((from, i) =>
		PLANS.flatMap((to, j) => {
			const value = [
				[3800, 640, 210, 30, 0],
				[260, 1900, 520, 90, 10],
				[90, 120, 1310, 260, 45],
				[10, 20, 110, 420, 95],
				[0, 0, 15, 40, 160],
			][i]?.[j];
			return value === undefined || value === 0 ? [] : [{ from, to, value }];
		}),
	),
	nodes: PLANS.map((key) => ({ key })),
};

const TEAMS = [
	"Support",
	"Billing",
	"Onboarding",
	"Platform engineering",
	"Sales",
	"Customer success",
	"Security and compliance review",
	"Finance",
	"Data",
];

/** Tickets handed from team to team in a month: most pairs hand a few, one count never arrived. */
const HANDOFFS: ChordData<Value> = {
	links: [
		...TEAMS.flatMap((from, i) =>
			TEAMS.flatMap((to, j) =>
				i === j || (i * 7 + j * 3) % 4 === 0
					? []
					: [{ from, to, value: (((i + 1) * 37 + (j + 2) * 13) % 97) + (i === 0 ? 120 : 0) }],
			),
		),
		{ from: "Data", to: "Support", value: null },
	],
};

const SOURCES = ["Search", "Referral", "Paid social", "Partners", "Events and webinars", "Direct"];
const OUTCOMES = ["Converted", "Still in trial", "Churned in trial", "Never activated"];

/** Trials by where they came from and how they ended. */
const TRIALS: ChordData<Value> = {
	links: SOURCES.flatMap((from, i) =>
		OUTCOMES.map((to, j) => ({ from, to, value: (((i + 2) * (j + 3) * 37) % 410) + 20 })),
	),
};

const ringsCards: Section["cards"] = [
	{
		title: "Who moved, and who gained",
		note: "Each plan is a piece of the ring as long as all it sent and received. Each move is its own ribbon in its sender's colour, as wide at both ends, touching the ring where it leaves and stopping just short of it where it arrives. Those who stayed on their plan are not drawn: the words say how many.",
		span: 7,
		height: 460,
		draw: (env) =>
			chordChart(
				MOVES,
				{
					title: "Team gained the most from the other plans",
					subtitle: "Customers who changed plan last quarter",
					measure: customers,
				},
				env,
			),
	},
	{
		title: "A crowded chord",
		note: "Nine teams in a tile: the six that hand on the most take the palette's colours and the rest are grey, each still its own piece. Long names are cut and the amounts give way before the ring does. One count never arrived: the words name it, and the reader's table says so in its cell.",
		span: 5,
		height: 320,
		draw: (env) =>
			chordChart(
				HANDOFFS,
				{ title: "Tickets handed between teams", measure: measure("Tickets", { whole: true }) },
				env,
			),
	},
	{
		title: "A loom from last year to this",
		note: "Last year's plans on the left, this year's on the right, in the same order. Follow a ribbon to its plan on the right. A ribbon returning to the same plan counts the customers who stayed. A ribbon between two plans runs from its sender's colour to its receiver's.",
		span: 7,
		height: 420,
		draw: (env) =>
			loomChart(
				YEAR,
				{
					title: "Most customers kept their plan",
					subtitle: "Plan last year to plan this year",
					measure: customers,
					fromLabel: "Last year",
					toLabel: "This year",
				},
				env,
			),
	},
	{
		title: "Sides that share nothing",
		note: "Where nothing is on both sides, each side stands largest at the top. The outcomes send nothing, so they are grey and every ribbon keeps its source's colour.",
		span: 5,
		height: 320,
		draw: (env) =>
			loomChart(
				TRIALS,
				{
					title: "Trials by source and outcome",
					measure: measure("Trials", { whole: true }),
					fromLabel: "Source",
					toLabel: "Outcome",
				},
				env,
			),
	},
	{
		title: "Toward a goal",
		note: "A progress ring beside a headline number: a grey track for the goal and an arc from twelve o'clock as long as the share reached, with flat ends so the share is exact. No number inside: the headline is the number.",
		span: 3,
		height: 120,
		draw: (env) =>
			progressChart(
				{ value: 360, goal: 500 },
				{ measure: measure("Signups", { whole: true }) },
				env,
			),
	},
	{
		title: "Past a limit",
		note: "A goal the measure says to stay under: past it the ring is whole, in the bad colour, and the words say over. It never laps.",
		span: 3,
		height: 120,
		draw: (env) =>
			progressChart(
				{ value: 46_000, goal: 40_000 },
				{ measure: measure("Spend", { currency: "USD", better: "down" }) },
				env,
			),
	},
];

/** The chord, the loom and the progress ring: first on the page, as the showpiece. */
export const rings: Section = {
	title: "Chords, looms and rings",
	lead: "Who moved where, drawn as ribbons between arcs: a chord when the two ends are one set of things, a loom when they are two, as last year's plan and this year's. Point at a ribbon or an arc and the rest fades back, so one of twenty crossing ribbons can be read alone. A progress ring sits beside a headline number and shows how far it is toward its goal.",
	cards: ringsCards,
};
