import { flowChart, measure } from "../src/index";
import type { Section } from "./page";

// Flows: where a quantity goes, stage by stage. A cancel flow's sessions split into kept and
// left, and the kept split again by what kept them; trials into plans; visitors by channel.

const sessions = measure("Sessions", { whole: true });
const trials = measure("Trials", { whole: true });
const visitors = measure("Visitors", { whole: true });
const mrr = measure("MRR", { currency: "USD" });

/** A cancel flow: of the sessions started, who stayed and why, and who left. */
const cancelFlow = {
	nodes: [
		{ key: "start", label: "Started cancel" },
		{ key: "kept", label: "Kept", tone: "good" as const },
		{ key: "left", label: "Left", tone: "bad" as const },
		{ key: "discount", label: "Took a discount" },
		{ key: "pause", label: "Paused" },
		{ key: "plan", label: "Changed plan" },
	],
	links: [
		{ from: "start", to: "kept", value: 1300 },
		{ from: "start", to: "left", value: 2700 },
		{ from: "kept", to: "discount", value: 700 },
		{ from: "kept", to: "pause", value: 400 },
		{ from: "kept", to: "plan", value: 200 },
	],
};

/** Trials into plans and billing: four stages, each plan told apart by its own colour. */
const trialFlow = {
	nodes: [
		{ key: "trial", label: "Started trial" },
		{ key: "starter", label: "Starter" },
		{ key: "team", label: "Team" },
		{ key: "business", label: "Business" },
		{ key: "lapsed", label: "Lapsed", tone: "neutral" as const },
		{ key: "monthly", label: "Monthly" },
		{ key: "annual", label: "Annual" },
		{ key: "renewed", label: "Renewed", tone: "good" as const },
		{ key: "cancelled", label: "Cancelled", tone: "bad" as const },
	],
	links: [
		{ from: "trial", to: "starter", value: 920 },
		{ from: "trial", to: "team", value: 690 },
		{ from: "trial", to: "business", value: 230 },
		{ from: "trial", to: "lapsed", value: 3160 },
		{ from: "starter", to: "monthly", value: 780 },
		{ from: "starter", to: "annual", value: 140 },
		{ from: "team", to: "monthly", value: 410 },
		{ from: "team", to: "annual", value: 280 },
		{ from: "business", to: "annual", value: 230 },
		{ from: "monthly", to: "renewed", value: 1010 },
		{ from: "monthly", to: "cancelled", value: 180 },
		{ from: "annual", to: "renewed", value: 610 },
		{ from: "annual", to: "cancelled", value: 40 },
	],
};

/** Channels a visitor came from, many and small, into what they did. */
const CHANNELS: readonly (readonly [string, number, number])[] = [
	["Search", 6200, 410],
	["Direct", 4100, 380],
	["Newsletter", 1900, 260],
	["Partners", 1300, 150],
	["Social", 1100, 40],
	["Podcast", 520, 60],
	["Events", 410, 70],
	["Webinars", 380, 55],
	["Reviews site", 260, 30],
	["Community", 210, 25],
	["Affiliates", 160, 20],
	["Docs", 140, 15],
];

const channelFlow = {
	links: CHANNELS.flatMap(([channel, visits, signups]) => [
		{ from: channel, to: "Signed up", value: signups },
		{ from: channel, to: "Bounced", value: visits - signups },
	]),
	nodes: [
		{ key: "Signed up", label: "Signed up", tone: "good" as const },
		{ key: "Bounced", label: "Bounced", tone: "neutral" as const },
	],
};

/** Revenue moving between plans in a month, one path not tracked and one that moved nothing. */
const PLANS = ["Starter", "Team", "Business"];
const planMoves = {
	nodes: [
		...PLANS.map((plan) => ({ key: `was ${plan}`, label: plan })),
		...PLANS.map((plan) => ({ key: `now ${plan}`, label: plan })),
		{ key: "churned", label: "Churned", tone: "bad" as const },
	],
	links: [
		{ from: "was Starter", to: "now Starter", value: 41_000 },
		{ from: "was Starter", to: "now Team", value: 6200 },
		{ from: "was Starter", to: "churned", value: 3100 },
		{ from: "was Team", to: "now Team", value: 88_000 },
		{ from: "was Team", to: "now Business", value: 9400 },
		{ from: "was Team", to: "now Starter", value: 2300 },
		{ from: "was Team", to: "churned", value: null },
		{ from: "was Business", to: "now Business", value: 120_000 },
		{ from: "was Business", to: "now Team", value: 0 },
		{ from: "was Business", to: "churned", value: 4800 },
	],
};

export const flow: Section = {
	title: "Flows",
	lead: "A flow follows a quantity stage by stage: each node a bar as tall as what passes through it, each path a ribbon as thick as what took it, on one scale for the whole chart. The ribbons take the colour of where they came from, so the eye can follow a path from left to right.",
	cards: [
		{
			title: "Where the cancels went",
			note: "One colour for the flow; green and red only for the outcomes that are better and worse, and for what flows on from them, and a pointer and the table say which in words too. Each label gives its share of everyone who started.",
			span: 7,
			height: 280,
			draw: (env) =>
				flowChart(
					cancelFlow,
					{
						title: "A third of cancel sessions ended kept",
						subtitle: "Cancel sessions, October",
						measure: sessions,
					},
					env,
				),
		},
		{
			title: "Narrow",
			note: "The same flow in a third of the width. Labels give up their share first, then cut their names to keep their values; a pointer reads a cut name whole.",
			span: 5,
			height: 280,
			draw: (env) => flowChart(cancelFlow, { title: "Cancel sessions", measure: sessions }, env),
		},
		{
			title: "Told apart by branch",
			note: "Asked to, each plan takes its own palette colour and its ribbons keep it, so each billing choice can be traced back to its plan. Where plans meet, the node is the chart's own colour. Renewed and cancelled are good and bad, so the plans skip the palette's green.",
			span: 12,
			height: 300,
			draw: (env) =>
				flowChart(
					trialFlow,
					{
						title: "Most paying trials choose monthly billing",
						subtitle: "Trials started in the third quarter, by plan and billing",
						measure: trials,
						branches: true,
					},
					env,
				),
		},
		{
			title: "Many small nodes",
			note: "Twelve channels do not fit the height, so the smallest fold into one Other node that says how many it holds. Every visitor is still drawn.",
			span: 6,
			height: 260,
			draw: (env) =>
				flowChart(channelFlow, { title: "Search brings the most signups", measure: visitors }, env),
		},
		{
			title: "Missing is not zero",
			note: "Team's path to Churned was not tracked, so Team and Churned are at least what their other paths add up to (≥), and no share of the month's revenue is written: the whole is not known. A path that moved nothing is not drawn either, and the line under the plot names both, each by why.",
			span: 6,
			height: 260,
			draw: (env) =>
				flowChart(
					planMoves,
					{ title: "Revenue by plan, start to end of month", measure: mrr, source: "Billing" },
					env,
				),
		},
	],
};
