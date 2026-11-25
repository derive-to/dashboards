import { measure, treemapChart } from "../src/index";
import type { Section } from "./page";

// Treemaps: the parts of one whole when there are many of them, each a cell whose area is its
// share, so the few parts that make most of the whole are found at a glance.

const answers = measure("Answers", { whole: true });
const mrr = measure("MRR", { currency: "USD" });
const tickets = measure("Tickets", { whole: true });
const spend = measure("Cloud spend", { currency: "USD" });
const trials = measure("Trials", { whole: true });

/** Why customers said they cancelled, last quarter. */
const reasons = [
	{ label: "Too expensive", value: 1240 },
	{ label: "Missing a feature we need", value: 860 },
	{ label: "Switched to another tool", value: 610 },
	{ label: "No longer needed", value: 470 },
	{ label: "Too hard to set up", value: 330 },
	{ label: "Poor support", value: 240 },
	{ label: "Billing problem", value: 180 },
	{ label: "Too slow", value: 150 },
	{ label: "Data privacy concerns", value: 95 },
	{ label: "Pausing for now", value: 80 },
	{ label: "Company closed", value: 60 },
];

/** Support topics, a few large and a long tail of small ones. */
const TOPICS = [
	["Login and SSO", 1820],
	["Billing questions", 1460],
	["Data import", 1210],
	["Dashboard sharing", 960],
	["API errors", 840],
	["Permissions", 720],
	["Email reports", 610],
	["Integrations", 540],
	["Slow queries", 470],
	["Exports", 410],
	["Mobile app", 360],
	["Alerts", 320],
	["Custom fields", 280],
	["Invoices", 240],
	["Webhooks", 210],
	["Filters", 180],
	["Time zones", 150],
	["Embedding", 130],
	["Audit log", 110],
	["Themes", 90],
	["Two-factor", 80],
	["Calendar sync", 70],
	["Bulk edit", 60],
	["Keyboard shortcuts", 50],
	["Dark mode", 44],
	["Printing", 38],
	["Archiving", 32],
	["Labels", 28],
	["Onboarding tour", 24],
	["Translations", 20],
	["Comments", 17],
	["Accessibility", 14],
	["Favourites", 12],
	["Notifications sound", 10],
	["Spreadsheet add-on", 8],
	["Legacy charts", 6],
	["Beta features", 5],
	["Sandbox", 4],
	["Status page", 3],
	["Other questions", 2],
] as const;

const topics = TOPICS.map(([label, value]) => ({ label, value }));

export const treemap: Section = {
	title: "Treemaps",
	lead: "A treemap shows the parts of one whole when there are too many for a pie: each cell's area is its share, laid out largest first from the top left, in one hue that deepens with the share. Cells write as much as fits, parts too small to point at fold into Other, and what has no area is named, never drawn as nothing.",
	cards: [
		{
			title: "Which few parts are most of it",
			note: "Eleven cancellation reasons. The largest cell is at the top left and the deepest; each cell writes its name, count and share while they fit, then fewer, and a long name breaks over lines before it is cut.",
			span: 7,
			height: 340,
			draw: (env) =>
				treemapChart(
					reasons,
					{
						title: "Price and missing features are half of all cancellations",
						subtitle: "Cancellation survey answers, last quarter",
						measure: answers,
					},
					env,
				),
		},
		{
			title: "A few large parts",
			note: "Five plans, in the palette's fourth colour. The large cells say their name, value and share of the whole; the small ones drop the share, then the value, and keep their name.",
			span: 5,
			height: 340,
			draw: (env) =>
				treemapChart(
					[
						{ label: "Enterprise", value: 182_400 },
						{ label: "Business", value: 121_700 },
						{ label: "Team", value: 64_300 },
						{ label: "Starter", value: 22_900 },
						{ label: "Legacy", value: 8100 },
					],
					{
						title: "Enterprise is nearly half of MRR",
						subtitle: "Monthly recurring revenue by plan, October",
						measure: mrr,
						slot: 3,
					},
					env,
				),
		},
		{
			title: "A long tail folds into Other",
			note: "Forty topics. The ones too small for a pointer to find are folded into one grey Other cell, which says how many it holds; its tooltip and the summary name them.",
			span: 12,
			height: 320,
			draw: (env) =>
				treemapChart(
					topics,
					{
						title: "Sign-in, billing and imports are nearly two in five tickets",
						subtitle: "Tickets by topic, last 90 days",
						measure: tickets,
					},
					env,
				),
		},
		{
			title: "What has no area is named",
			note: "A credit is below zero and one service was not reported. Neither has a cell. The line under the plot names both by why, the one not reported first: the shares the cells write are of the services above zero, so neither is in them, as a pointer is told.",
			span: 7,
			height: 280,
			draw: (env) =>
				treemapChart(
					[
						{ label: "Compute", value: 48_200 },
						{ label: "Storage", value: 21_900 },
						{ label: "Data warehouse", value: 18_400 },
						{ label: "Network egress", value: 9600 },
						{ label: "Logging", value: 6200 },
						{ label: "Queues", value: 2100 },
						{ label: "DNS", value: 400 },
						{ label: "Committed-use credit", value: -7500 },
						{ label: "Machine learning", value: null },
					],
					{
						title: "Compute is nearly half of reported cloud spend",
						subtitle: "Cloud bill by service, October",
						measure: spend,
						slot: 1,
					},
					env,
				),
		},
		{
			title: "Too small to draw is named, not folded",
			note: "Two channels brought five trials between them: too few for a cell a pointer could find, even together. Other does not take a larger channel to make room for them. They are left out, their room is left as surface so every cell keeps its share of the whole, the line under the plot names them, and the summary gives their sum.",
			span: 5,
			height: 280,
			draw: (env) =>
				treemapChart(
					[
						{ label: "Organic search", value: 4120 },
						{ label: "Referral", value: 2260 },
						{ label: "Paid search", value: 1480 },
						{ label: "Partner", value: 640 },
						{ label: "Conference", value: 3 },
						{ label: "Podcast", value: 2 },
					],
					{
						title: "Organic search brings nearly half of trials",
						subtitle: "Trials started by channel, October",
						measure: trials,
						slot: 2,
					},
					env,
				),
		},
		{
			title: "A narrow box",
			note: "The same reasons in a quarter of the width. Long names break over lines before they are cut, a cut name keeps its first letters, and the smallest cells write nothing but are still found by a pointer.",
			span: 3,
			height: 280,
			draw: (env) =>
				treemapChart(reasons, { title: "Why customers cancel", measure: answers }, env),
		},
	],
};
