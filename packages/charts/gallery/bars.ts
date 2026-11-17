import {
	areaChart,
	barChart,
	columnChart,
	type Env,
	measure,
	type Series,
	type TimeTable,
} from "../src/index";
import type { Card, Section } from "./page";
import { buckets, walk } from "./time";

// Columns, areas and ranked bars: how a whole is made up over time, gains against losses, and
// a ranking read against a benchmark.

const usd = measure("Revenue", { currency: "USD" });
const customers = measure("Customers", { whole: true });
const rate = measure("Churn rate", { percent: true, better: "down" });

function byRegion(): TimeTable {
	const x = buckets("2025-10-01", { grain: "month", count: 14, running: true });
	const cut = (values: number[]) => values.map((v, i) => (i === 13 ? Math.round(v * 0.5) : v));
	const region = (label: string, slot: number, from: number, growth: number): Series => ({
		key: label,
		label,
		slot,
		measure: usd,
		values: cut(walk(14, { from, growth, noise: 0.08, seed: 70 + slot })),
	});
	return {
		x,
		series: [
			region("North America", 0, 52_000, 0.03),
			region("Europe", 1, 31_000, 0.045),
			region("Asia Pacific", 2, 14_000, 0.07),
			{ ...region("Other", 9, 6000, 0.01), other: true },
		],
	};
}

function movement(): TimeTable {
	const x = buckets("2026-01-01", { grain: "month", count: 10 });
	const part = (label: string, slot: number, values: number[]): Series => ({
		key: label,
		label,
		slot,
		measure: customers,
		values,
	});
	return {
		x,
		series: [
			part("New", 2, walk(10, { from: 210, growth: 0.04, noise: 0.2, seed: 81 })),
			part("Reactivated", 0, walk(10, { from: 48, growth: 0.02, noise: 0.3, seed: 82 })),
			part(
				"Churned",
				1,
				walk(10, { from: 120, growth: 0.015, noise: 0.25, seed: 83 }).map((v) => -v),
			),
		],
	};
}

function churn(): TimeTable {
	const x = buckets("2026-06-01", { grain: "month", count: 6 });
	const plan = (label: string, slot: number, from: number): Series => ({
		key: label,
		label,
		slot,
		measure: rate,
		values: walk(6, { from, growth: -0.03, noise: 0.25, seed: 90 + slot }).map((v) => v / 10_000),
	});
	return { x, series: [plan("Starter", 3, 620), plan("Team", 2, 380), plan("Enterprise", 0, 140)] };
}

function traffic(): TimeTable {
	const x = buckets("2026-08-17", { grain: "week", count: 13 });
	const source = (label: string, slot: number, from: number, growth: number): Series => ({
		key: label,
		label,
		slot,
		measure: measure("Sessions", { whole: true }),
		values: walk(13, { from, growth, noise: 0.12, seed: 100 + slot }),
	});
	return {
		x,
		series: [
			source("Organic", 0, 8200, 0.02),
			source("Direct", 1, 5100, 0.005),
			source("Referral", 2, 2400, 0.06),
			source("Paid", 3, 3000, -0.02),
		],
	};
}

const REASONS = [
	{ label: "Too expensive", value: 0.312, against: 0.24 },
	{ label: "Missing a feature we need", value: 0.221, against: 0.19 },
	{ label: "Switched to another tool", value: 0.148, against: 0.21 },
	{ label: "No longer needed", value: 0.117, against: 0.13 },
	{ label: "Too hard to set up", value: 0.083, against: 0.05 },
	{ label: "Billing or payment problem", value: 0.041, against: 0.08 },
	{ label: "Other", value: 0.078, other: true },
];

type Make = (span: number, height: number) => Env;

const CARDS: readonly ((card: Make) => Card)[] = [
	(card) => ({
		title: "Stacked, named at the end",
		note: "Each segment is named beside the last column, so the legend is the chart. Other is the quiet grey on top. The month still running is faint.",
		span: 7,
		scene: columnChart(
			byRegion(),
			{
				title: "Asia Pacific is now a tenth of revenue",
				subtitle: "Monthly revenue by region",
			},
			card(7, 360),
		),
	}),
	(card) => ({
		title: "Gains above, losses below",
		note: "New and reactivated customers stack up from zero; churned customers hang under it. The zero line is the only heavy line on the chart.",
		span: 5,
		scene: columnChart(
			movement(),
			{
				title: "Growth is outrunning churn",
				subtitle: "Customers gained and lost each month",
				labels: "legend",
			},
			card(5, 360),
		),
	}),
	(card) => ({
		title: "A whole and its parts",
		note: "Stacked bands for values that add up. The same chart given a rate would draw lines instead.",
		span: 6,
		scene: areaChart(
			traffic(),
			{
				title: "Referral traffic is the part that is growing",
				subtitle: "Weekly sessions by source",
				curve: "smooth",
			},
			card(6, 340),
		),
	}),
	(card) => ({
		title: "A rate is never stacked",
		note: "Churn rates by plan, asked for as stacked columns. Rates do not add up, so the columns stand side by side.",
		span: 6,
		scene: columnChart(
			churn(),
			{
				title: "Starter churns four times as fast as Enterprise",
				subtitle: "Monthly churn rate by plan",
				arrange: "stacked",
			},
			card(6, 340),
		),
	}),
	(card) => ({
		title: "Ranked, against a benchmark",
		note: "Sorted by value with Other last. The tick on each bar is the same reason's share across all customers, so every number has something to be read against.",
		span: 7,
		scene: barChart(
			REASONS,
			{
				title: "Price is the first reason Starter customers leave",
				subtitle: "Share of cancellations by reason, Starter plan. Ticks: all plans",
				measure: measure("Share of cancellations", { percent: true }),
				againstLabel: "all plans",
				slot: 1,
			},
			card(7, 300),
		),
	}),
	(card) => ({
		title: "One row in focus",
		note: "The same ranking with one row kept in colour. Negative values run left of zero, their numbers on the outside.",
		span: 5,
		scene: barChart(
			[
				{ label: "Enterprise", value: 0.184 },
				{ label: "Scale", value: 0.131 },
				{ label: "Team", value: 0.092 },
				{ label: "Pro", value: 0.047 },
				{ label: "Starter", value: -0.061 },
				{ label: "Education", value: -0.083 },
				{ label: "Legacy", value: -0.128 },
			],
			{
				title: "Legacy plans are shrinking fastest",
				subtitle: "Net revenue change by plan, last 90 days",
				measure: measure("Net revenue change", { percent: true, better: "up" }),
				sort: "value",
				focus: ["Legacy"],
				slot: 1,
			},
			card(5, 300),
		),
	}),
];

export function bars(card: Make): Section {
	return {
		title: "Columns, areas and bars",
		lead: "Values that add up are stacked, and a loss hangs below zero. A rate is never stacked: asked to, the chart stands its columns side by side. Rankings lie down, so every name can be read, and carry their numbers on the bars.",
		cards: CARDS.map((make) => make(card)),
	};
}
