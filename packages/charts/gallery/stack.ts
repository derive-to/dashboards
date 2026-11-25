import { measure, stackChart } from "../src/index";
import type { Section } from "./page";

// Bars by category, each split into the same parts: stacked, as shares, or side by side. The
// data is a made-up subscription business.

const sessions = measure("Sessions", { whole: true });
const revenue = measure("Revenue", { currency: "USD" });
const churn = measure("Churn rate", { percent: true, additive: false, better: "down" });
const hours = measure("Support hours", { whole: true });

const PLANS = [
	{ label: "Starter" },
	{ label: "Growth" },
	{ label: "Scale" },
	{ label: "Enterprise" },
	{ label: "Legacy" },
];
// Kept wears the palette's green, since it is the good outcome; the others take no green.
const OUTCOMES = [
	{ label: "Kept", slot: 2 },
	{ label: "Paused", slot: 1 },
	{ label: "Left", slot: 0 },
];
/** Cancel sessions by plan: kept, paused, left. */
const BY_OUTCOME = [
	[412, 138, 590],
	[655, 160, 402],
	[388, 71, 156],
	[214, 25, 41],
	[96, 30, 118],
];

const REGIONS = [
	"North America",
	"Europe",
	"Asia Pacific",
	"Latin America",
	"Middle East",
	"Africa",
];
const PRODUCTS = [
	"Core",
	"Analytics",
	"Automations",
	"Seats",
	"Storage",
	"Support plans",
	"Training",
	"Marketplace",
].map((label) => ({ label }));
/** Monthly revenue by region and product, in thousands. */
const BY_PRODUCT = [
	[412, 188, 121, 96, 41, 22, 9, 6],
	[301, 140, 77, 88, 30, 18, 12, 4],
	[166, 61, 52, 40, 22, 6, 4, 3],
	[74, 21, 18, 16, 8, 3, 1, 2],
	[51, 18, 11, 9, 6, 2, 2, 1],
	[22, 6, 4, 5, 2, 1, 0, 1],
].map((row) => row.map((v) => v * 1000));

const TEAMS = [
	{ label: "Billing" },
	{ label: "Onboarding" },
	{ label: "Integrations" },
	{ label: "Enterprise desk" },
];
const CHANNELS = [{ label: "Email" }, { label: "Chat" }, { label: "Phone" }];

const MANY = [
	"Starter monthly",
	"Starter annual",
	"Growth monthly",
	"Growth annual",
	"Scale monthly",
	"Scale annual",
	"Enterprise",
	"Education",
	"Nonprofit",
	"Partner resale",
	"Legacy basic",
	"Legacy pro",
	"Free trial",
	"Internal",
];

export const stack: Section = {
	title: "Bars split into parts",
	lead: "Several wholes side by side, each cut into the same parts, in the same colours and the same order in every bar. Stacked, a bar keeps its length and its total is written at its end; as shares, every bar is the whole width, so the split is what is compared; a rate or an average is never stacked, and its parts stand side by side.",
	cards: [
		{
			title: "Stacked, totals at the ends",
			note: "Each bar is as long as its plan's sessions, cut into what the customer did, each segment as long as its value on the one scale, the gaps between them aside, so a part compares across plans. The parts keep their order and colour in every bar, named once in the legend; the total sits past each bar's end, as ranked bars write theirs.",
			span: 7,
			height: 250,
			draw: (env) =>
				stackChart(
					{ rows: PLANS, parts: OUTCOMES, values: BY_OUTCOME },
					{
						title: "Growth sees the most cancel sessions",
						subtitle: "Cancel sessions by plan and outcome, last 90 days",
						measure: sessions,
					},
					env,
				),
		},
		{
			title: "As shares of each bar",
			note: "The same sessions with every bar the whole width: the bars lose their sizes and the split is what reads. Starter loses half its cancels; Enterprise keeps three in four. The axis along the foot gives the shares.",
			span: 5,
			height: 250,
			draw: (env) =>
				stackChart(
					{ rows: PLANS, parts: OUTCOMES, values: BY_OUTCOME },
					{
						title: "Enterprise keeps the most",
						subtitle: "Outcome of cancel sessions, share of each plan",
						measure: sessions,
						arrange: "share",
					},
					env,
				),
		},
		{
			title: "Many parts, by total",
			note: "Past the palette's six colours, the two smallest products over all regions fold into one grey Other, last in every bar. Sorted by total, largest first.",
			span: 7,
			height: 280,
			draw: (env) =>
				stackChart(
					{
						rows: REGIONS.map((label) => ({ label })).toReversed(),
						parts: PRODUCTS,
						values: BY_PRODUCT.toReversed(),
					},
					{
						title: "Revenue by region and product",
						subtitle: "October",
						measure: revenue,
						sort: "value",
					},
					env,
				),
		},
		{
			title: "A rate stands side by side",
			note: "Churn is a rate: stacking two rates would draw a sum that means nothing, so asked to stack, the parts stand side by side as thin bars from zero, read on the axis along the foot.",
			span: 5,
			height: 280,
			draw: (env) =>
				stackChart(
					{
						rows: PLANS,
						parts: [{ label: "Monthly" }, { label: "Annual" }],
						values: [
							[0.061, 0.024],
							[0.043, 0.018],
							[0.029, 0.011],
							[0.012, 0.004],
							[0.072, 0.031],
						],
					},
					{
						title: "Annual plans churn less",
						subtitle: "Monthly churn rate by plan and billing period",
						measure: churn,
						arrange: "stacked",
					},
					env,
				),
		},
		{
			title: "Missing and below zero",
			note: "Integrations kept no phone log, so it has no segment rather than a zero one, and a pointer on its row is told its shares are of the channels with a value; the enterprise desk's phone hours were adjusted below zero, which has no length in a stack, and its row's shares are of the channels above zero. Neither row's total is written, and the line under the rows names both, each by why.",
			span: 6,
			height: 220,
			draw: (env) =>
				stackChart(
					{
						rows: TEAMS,
						parts: CHANNELS,
						values: [
							[212, 96, 44],
							[168, 141, 20],
							[88, 74, null],
							[40, 12, -6],
						],
					},
					{ title: "Support hours by team and channel", subtitle: "This week", measure: hours },
					env,
				),
		},
		{
			title: "More rows than room",
			note: "Fourteen plans in a narrow box: the rows that fit, then a line that names the rest. A name too long for its column is cut, and a pointer reads it whole.",
			span: 3,
			height: 300,
			draw: (env) =>
				stackChart(
					{
						rows: MANY.map((label) => ({ label })),
						parts: OUTCOMES,
						values: MANY.map((_l, i) => [
							120 + ((i * 53) % 170),
							20 + ((i * 31) % 60),
							60 + ((i * 71) % 190),
						]),
					},
					{ title: "Cancel sessions by plan", measure: sessions },
					env,
				),
		},
	],
};
