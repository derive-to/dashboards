import { funnelChart, measure, waterfallChart } from "../src/index";
import type { Section } from "./page";

// Funnels and waterfalls: how many people made it through each step and where they were lost,
// and how one total became another, step by step.

const people = measure("People", { whole: true, better: "up" });
const mrr = measure("MRR", { currency: "USD", better: "up" });
const tickets = measure("Open tickets", { whole: true, better: "down" });
const margin = measure("Gross margin", { percent: true, better: "up" });

/** How the host writes a size in a share: points to a tenth, with no sign (the chart adds it). */
const inPoints = (size: number) => `${(size * 100).toFixed(1)} pts`;

export const funnel: Section = {
	title: "Funnels and waterfalls",
	lead: "A funnel is drawn as lengths from one edge, each step read against the first and the one before, with the worst leak marked. A waterfall walks a total to another, each change floating where it happened and coloured by whether it helped.",
	cards: [
		{
			title: "Lengths, not a trapezoid",
			note: "Every bar starts at the same edge, so lengths compare honestly. The pale bar behind each is the step before; the step that loses the largest share is marked in red and in words.",
			span: 7,
			height: 250,
			draw: (env) =>
				funnelChart(
					[
						{ label: "Visited pricing", value: 18_400 },
						{ label: "Started trial", value: 9150 },
						{ label: "Added a teammate", value: 2140 },
						{ label: "Connected data", value: 1610 },
						{ label: "Paid", value: 1130 },
					],
					{
						title: "Most trials stall before a teammate joins",
						subtitle: "Signups this quarter, by the furthest step reached",
						measure: people,
					},
					env,
				),
		},
		{
			title: "Missing is not zero",
			note: "One step was not tracked. Its row keeps its name and nothing else, and no rate is worked out into it or out of it. The steps after it still say their share of the first.",
			span: 5,
			height: 250,
			draw: (env) =>
				funnelChart(
					[
						{ label: "Opened invite", value: 4200 },
						{ label: "Created account", value: 3310 },
						{ label: "Completed profile", value: null },
						{ label: "Built a dashboard", value: 1480 },
						{ label: "Shared it", value: 610 },
					],
					{
						title: "Fewer than half of new accounts share a dashboard",
						subtitle: "Invited users, last 30 days",
						measure: people,
						slot: 2,
					},
					env,
				),
		},
		{
			title: "Changes float between totals",
			note: "Each change runs from the running total before it to the one after, green when it helps and red when it hurts, with its sign. A hairline carries the running total down.",
			span: 6,
			height: 220,
			draw: (env) =>
				waterfallChart(
					[
						{ label: "Starting MRR", value: 482_000, kind: "total" },
						{ label: "New", value: 38_400 },
						{ label: "Expansion", value: 21_700 },
						{ label: "Contraction", value: -9800 },
						{ label: "Churned", value: -27_300 },
						{ label: "Ending MRR", value: 505_000, kind: "total" },
					],
					{
						title: "New business outran churn in October",
						subtitle: "Monthly recurring revenue, October",
						measure: mrr,
					},
					env,
				),
		},
		{
			title: "When down is good",
			note: "The measure says fewer open tickets is better, so the tickets resolved are green and the ones opened are red. The colours follow the meaning, not the direction.",
			span: 6,
			height: 220,
			draw: (env) =>
				waterfallChart(
					[
						{ label: "Open on Monday", value: 1240, kind: "total" },
						{ label: "Opened", value: 860 },
						{ label: "Resolved", value: -1020 },
						{ label: "Reopened", value: 95 },
						{ label: "Open on Sunday", value: 1175, kind: "total" },
					],
					{
						title: "The support backlog shrank a little this week",
						subtitle: "Open tickets, week of 9 November",
						measure: tickets,
					},
					env,
				),
		},
		{
			title: "A share moves in points",
			note: "Margin is a share, so a change in it is written in points, signed by the chart: pricing added 2.4 points, not 2.4% or 3.9%. The totals stay percents, and the changes still walk from one to the other.",
			span: 12,
			height: 220,
			draw: (env) =>
				waterfallChart(
					[
						{ label: "Q2 margin", value: 0.612, kind: "total" },
						{ label: "Pricing", value: 0.024 },
						{ label: "Discounts", value: -0.009 },
						{ label: "Cloud costs", value: -0.013 },
						{ label: "Product mix", value: 0.006 },
						{ label: "Q3 margin", value: 0.62, kind: "total" },
					],
					{
						title: "Pricing more than paid for higher cloud costs",
						subtitle: "Gross margin, second quarter to third",
						measure: margin,
						points: inPoints,
					},
					env,
				),
		},
	],
};
