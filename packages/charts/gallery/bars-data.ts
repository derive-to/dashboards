import { measure, type TimeTable, timeBuckets } from "../src/index";
import { rateOf, seriesOf } from "./sample";

// The sample data the columns, areas and bars are drawn from. It is a file of its own because
// the section's ten cards and this data together would pass the 250 lines a file may have.

const usd = measure("Revenue", { currency: "USD" });
const customers = measure("Customers", { whole: true });
const rate = measure("Churn rate", { percent: true, better: "down" });

/** Revenue by region over fourteen months, the last still running: half of it is in. */
export const byRegion = (): TimeTable => ({
	x: timeBuckets("2025-10-01", { grain: "month", count: 14, running: true }),
	series: seriesOf(
		14,
		[
			{ label: "North America", slot: 0, from: 52_000, growth: 0.03 },
			{ label: "Europe", slot: 1, from: 31_000, growth: 0.045 },
			{ label: "Asia Pacific", slot: 2, from: 14_000, growth: 0.07 },
			{ label: "Other", slot: 9, from: 6000, growth: 0.01, other: true },
		].map((part) => ({ ...part, noise: 0.08, seed: 70 + part.slot, running: 0.5 })),
		usd,
	),
});

/** Customers gained and lost each month: the churned ones below zero. */
export const movement = (): TimeTable => ({
	x: timeBuckets("2026-01-01", { grain: "month", count: 10 }),
	series: seriesOf(
		10,
		[
			{ label: "New", slot: 2, from: 210, growth: 0.04, noise: 0.2, seed: 81 },
			{ label: "Reactivated", slot: 0, from: 48, growth: 0.02, noise: 0.3, seed: 82 },
			{ label: "Churned", slot: 1, from: 120, growth: 0.015, noise: 0.25, seed: 83 },
		],
		customers,
	).map((s) =>
		s.key === "Churned" ? { ...s, values: s.values.map((v) => (v === null ? null : -v)) } : s,
	),
});

/** Churn rate by plan: values that do not add up. */
export const churn = (): TimeTable => ({
	x: timeBuckets("2026-06-01", { grain: "month", count: 6 }),
	series: seriesOf(
		6,
		[
			{ label: "Starter", slot: 3, from: 620 },
			{ label: "Team", slot: 2, from: 380 },
			{ label: "Enterprise", slot: 0, from: 140 },
		].map((part) => ({ ...part, growth: -0.03, noise: 0.25, seed: 90 + part.slot })),
		rate,
	).map((s) => rateOf(s, 10_000)),
});

/** Weekly sessions by source; the data starts part of the way into the first week. */
export const traffic = (): TimeTable => ({
	x: timeBuckets("2026-08-17", { grain: "week", count: 13, late: true }),
	series: seriesOf(
		13,
		[
			{ label: "Organic", slot: 0, from: 8200, growth: 0.02 },
			{ label: "Direct", slot: 1, from: 5100, growth: 0.005 },
			{ label: "Referral", slot: 2, from: 2400, growth: 0.06 },
			{ label: "Paid", slot: 3, from: 3000, growth: -0.02 },
		].map((part) => ({ ...part, noise: 0.12, seed: 100 + part.slot })),
		measure("Sessions", { whole: true }),
	),
});

/** New customers by plan over six months. */
export const newByPlan = (): TimeTable => ({
	x: timeBuckets("2026-05-01", { grain: "month", count: 6 }),
	series: seriesOf(
		6,
		[
			{ label: "Starter", slot: 3, from: 140, growth: -0.04, noise: 0.15, seed: 111 },
			{ label: "Team", slot: 2, from: 90, growth: 0.03, noise: 0.15, seed: 112 },
			{ label: "Enterprise", slot: 0, from: 30, growth: 0.09, noise: 0.15, seed: 113 },
		],
		customers,
	),
});

export const REASONS = [
	{ label: "Too expensive", value: 0.312, against: 0.24 },
	{ label: "Missing a feature we need", value: 0.221, against: 0.19 },
	{ label: "Switched to another tool", value: 0.148, against: 0.21 },
	{ label: "No longer needed", value: 0.117, against: 0.13 },
	{ label: "Too hard to set up", value: 0.083, against: 0.05 },
	{ label: "Billing or payment problem", value: 0.041, against: 0.08 },
	{ label: "Other", value: 0.078, other: true },
];

export const PLANS = [
	{ label: "Enterprise", value: 0.184 },
	{ label: "Scale", value: 0.131 },
	{ label: "Team", value: 0.092 },
	{ label: "Pro", value: 0.047 },
	{ label: "Starter", value: -0.061 },
	{ label: "Education", value: -0.083 },
	{ label: "Legacy", value: -0.128 },
];

/** Support tickets opened on each day of the week, in the week's own order. */
export const WEEKDAYS = [
	{ label: "Monday", value: 412 },
	{ label: "Tuesday", value: 365 },
	{ label: "Wednesday", value: 341 },
	{ label: "Thursday", value: 322 },
	{ label: "Friday", value: 287 },
	{ label: "Saturday", value: 96 },
	{ label: "Sunday", value: 118 },
];
