import { areaChart, barChart, columnChart, measure } from "../src/index";
import {
	byRegion,
	churn,
	movement,
	newByPlan,
	PLANS,
	REASONS,
	traffic,
	WEEKDAYS,
} from "./bars-data";
import { barOptionsCards } from "./bars-options";
import type { Section } from "./page";
import { shadeCards } from "./shade";

// Columns, areas and ranked bars: how a whole is made up over time, as values and as shares,
// gains against losses, a ranking read against a benchmark, and rows kept in their own order.

export const bars: Section = {
	title: "Columns, areas and bars",
	lead: "Values that add up are stacked, and a loss hangs below zero. A rate is never stacked: asked to, the chart stands its columns side by side. Rankings lie down, so every name can be read, and carry each number just past its bar's end.",
	cards: [
		{
			title: "Stacked, named at the end",
			note: "Each segment is named beside the last column, so the legend is the chart. Other is the quiet grey on top. The month still running is faint.",
			span: 7,
			height: 360,
			draw: (env) =>
				columnChart(
					byRegion(),
					{
						title: "Asia Pacific is now a fifth of revenue",
						subtitle: "Monthly revenue by region",
					},
					env,
				),
		},
		{
			title: "Gains above, losses below",
			note: "New and reactivated customers stack up from zero; churned customers hang under it. The zero line is the only heavy line on the chart.",
			span: 5,
			height: 360,
			draw: (env) =>
				columnChart(
					movement(),
					{
						title: "Growth is outrunning churn",
						subtitle: "Customers gained and lost each month",
						naming: "legend",
					},
					env,
				),
		},
		{
			title: "A whole and its parts",
			note: "Stacked bands for values that add up, read against a goal: the dashed line, its name set under it, clear of the bands. The data starts partway into the first week, so that week's step is drawn faint, not read as a rise. The same chart given a rate would draw lines instead.",
			span: 6,
			height: 340,
			draw: (env) =>
				areaChart(
					traffic(),
					{
						title: "Referral traffic is the part growing fastest",
						subtitle: "Weekly sessions by source",
						curve: "smooth",
						references: [{ value: 24_000, label: "Goal" }],
					},
					env,
				),
		},
		{
			title: "Shares of the whole",
			note: "The regions as shares of each month's revenue, so every month is the same whole and the mix is what changes. The month still running is faint.",
			span: 6,
			height: 340,
			draw: (env) =>
				areaChart(
					byRegion(),
					{
						title: "Europe and Asia Pacific are a growing share",
						subtitle: "Share of monthly revenue by region",
						arrange: "share",
					},
					env,
				),
		},
		{
			title: "A rate is never stacked",
			note: "Churn rates by plan, asked for as stacked columns. Rates do not add up, so the columns stand side by side.",
			span: 4,
			height: 300,
			draw: (env) =>
				columnChart(
					churn(),
					{
						title: "Starter churns fastest",
						subtitle: "Monthly churn rate by plan",
						arrange: "stacked",
					},
					env,
				),
		},
		{
			title: "Side by side, asked for",
			note: "New customers by plan, grouped: every column starts at zero, so the plans compare by height.",
			span: 4,
			height: 300,
			draw: (env) =>
				columnChart(
					newByPlan(),
					{
						title: "Enterprise is catching up",
						subtitle: "New customers by plan",
						arrange: "grouped",
					},
					env,
				),
		},
		{
			title: "Each month as a whole",
			note: "The same customers as shares of each month: every column is the whole, and a tooltip gives each plan's share.",
			span: 4,
			height: 300,
			draw: (env) =>
				columnChart(
					newByPlan(),
					{
						title: "Starter is a shrinking share",
						subtitle: "Share of new customers by plan",
						arrange: "share",
					},
					env,
				),
		},
		{
			title: "Ranked, against a benchmark",
			note: "Sorted by value with Other last. The tick on each reason's bar is its share across all customers, so every reason has something to be read against; Other has no tick, since it is no one reason.",
			span: 7,
			height: 300,
			draw: (env) =>
				barChart(
					REASONS,
					{
						title: "Price is the first reason Starter customers leave",
						subtitle: "Share of cancellations by reason, Starter plan. Ticks: all plans",
						measure: measure("Share of cancellations", { percent: true }),
						againstLabel: "all plans",
						slot: 1,
					},
					env,
				),
		},
		{
			title: "One row in focus",
			note: "Net revenue change by plan, with one row, Legacy, kept in colour and the rest grey. A loss runs left of zero with its number past its end, so a number never sits on the far side of zero from its bar.",
			span: 5,
			height: 300,
			draw: (env) =>
				barChart(
					PLANS,
					{
						title: "Legacy plans are shrinking fastest",
						subtitle: "Net revenue change by plan, last 90 days",
						measure: measure("Net revenue change", { percent: true, better: "up" }),
						focus: ["Legacy"],
						slot: 1,
					},
					env,
				),
		},
		{
			title: "In the order given",
			note: "Days of the week keep their own order, so the chart is asked not to rank them: Sunday stays last though Saturday is lower. The week reads top to bottom, and the weekend's drop shows where it falls.",
			span: 12,
			height: 260,
			draw: (env) =>
				barChart(
					WEEKDAYS,
					{
						title: "Tickets fall by more than two thirds at the weekend",
						subtitle: "Support tickets opened by day of the week, last quarter",
						measure: measure("Tickets", { whole: true }),
						sort: "given",
					},
					env,
				),
		},
		...shadeCards,
		...barOptionsCards,
	],
};
