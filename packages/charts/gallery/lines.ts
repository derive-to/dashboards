import { type Env, lineChart, measure, type Series, type TimeTable } from "../src/index";
import type { Card, Section } from "./page";
import { buckets, walk } from "./time";

// Lines: revenue by plan with labels at the lines' ends, a single measure against the period
// before it, one series in focus among grey context, and a period still running.

const usd = measure("Revenue", { currency: "USD" });
const rate = measure("Conversion", { percent: true, better: "up" });
const count = measure("Signups", { whole: true });

const plan = (key: string, label: string, slot: number, values: number[]): Series => ({
	key,
	label,
	slot,
	values,
	measure: usd,
});

function revenue(): TimeTable {
	const x = buckets("2025-01-01", { grain: "month", count: 23, running: true });
	const cut = (values: number[]) => values.map((v, i) => (i === 22 ? Math.round(v * 0.55) : v));
	return {
		x,
		series: [
			plan(
				"ent",
				"Enterprise",
				0,
				cut(walk(23, { from: 21_000, growth: 0.05, noise: 0.07, seed: 7 })),
			),
			plan("pro", "Pro", 1, cut(walk(23, { from: 16_000, growth: 0.035, noise: 0.06, seed: 11 }))),
			plan("team", "Team", 2, cut(walk(23, { from: 14_500, growth: 0.02, noise: 0.08, seed: 3 }))),
			plan("free", "Starter", 3, cut(walk(23, { from: 6000, growth: 0.012, noise: 0.1, seed: 5 }))),
		],
	};
}

function signups(): TimeTable {
	const x = buckets("2026-08-17", { grain: "day", count: 91 });
	const now = walk(91, { from: 320, growth: 0.004, noise: 0.22, seed: 21 });
	const before = walk(91, { from: 290, growth: 0.002, noise: 0.2, seed: 22 });
	const weekly = (values: number[]) =>
		values.map((v, i) => Math.round(v * (i % 7 === 5 || i % 7 === 6 ? 0.62 : 1)));
	return {
		x,
		series: [
			{
				key: "signups",
				label: "Signups",
				slot: 0,
				values: weekly(now),
				previous: weekly(before),
				measure: count,
			},
		],
	};
}

function conversion(): TimeTable {
	const x = buckets("2026-06-01", { grain: "week", count: 24 });
	const names = ["Organic", "Paid search", "Referral", "Partners", "Social", "Email", "Events"];
	return {
		x,
		series: names.map((label, i) => ({
			key: label,
			label,
			slot: i,
			measure: rate,
			values: walk(24, {
				from: 400 + i * 55,
				growth: i === 2 ? 0.02 : 0.001,
				noise: 0.12,
				seed: 40 + i,
			}).map((v) => v / 10_000),
		})),
	};
}

function gaps(): TimeTable {
	const x = buckets("2026-09-01", { grain: "day", count: 45 });
	const values = walk(45, { from: 180, growth: 0.003, noise: 0.18, seed: 61 });
	const holes = (i: number) => (i >= 16 && i <= 22 && i !== 19) || i === 33;
	return {
		x,
		series: [
			{
				key: "p95",
				label: "p95 latency",
				slot: 4,
				measure: measure("Latency (ms)", { better: "down" }),
				values: values.map((v, i) => (holes(i) ? null : v)),
			},
		],
	};
}

type Make = (span: number, height: number) => Env;

const CARDS: readonly ((card: Make) => Card)[] = [
	(card) => ({
		title: "Labels at the ends",
		note: "Four plans, no legend. The labels were measured before the plot was sized, and moved apart only as far as they had to be. November is still running.",
		span: 7,
		scene: lineChart(
			revenue(),
			{
				title: "Enterprise passed Pro in the spring and kept going",
				subtitle: "Monthly recurring revenue by plan",
				source: "Sample data",
				events: [{ at: Date.parse("2025-11-10T00:00:00Z"), label: "New pricing" }],
			},
			card(7, 380),
		),
	}),
	(card) => ({
		title: "Against the period before",
		note: "One series with a wash under it; the 91 days before are the dotted line behind, in the same colour. The axis names months, since days would not fit.",
		span: 5,
		scene: lineChart(
			signups(),
			{
				title: "Signups are running ahead of last quarter",
				subtitle: "Daily signups, last 91 days against the 91 before",
			},
			card(5, 380),
		),
	}),
	(card) => ({
		title: "One story, grey context",
		note: "Seven channels, one in focus. Colour is kept for what the chart is about; everything else is context.",
		span: 6,
		scene: lineChart(
			conversion(),
			{
				title: "Referral conversion has doubled since June",
				subtitle: "Trial to paid, by channel, weekly",
				focus: ["Referral"],
				curve: "smooth",
				references: [{ value: 0.05, label: "Goal" }],
			},
			card(6, 340),
		),
	}),
	(card) => ({
		title: "Missing is not zero",
		note: "Five days with no data leave a gap, and a lone day between gaps is a dot. The line is never drawn across data that is not there.",
		span: 6,
		scene: lineChart(
			gaps(),
			{
				title: "Latency held steady through the outage",
				subtitle: "p95 response time, daily",
				wash: false,
			},
			card(6, 340),
		),
	}),
];

export function lines(card: Make): Section {
	return {
		title: "Lines",
		lead: "Each line is named where it ends, with its last value, so there is no legend to look up. A period still running is dotted and its dot is hollow: an unfinished month reads as unfinished, not as a fall.",
		cards: CARDS.map((make) => make(card)),
	};
}
