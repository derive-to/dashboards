import { lineChart, measure, type TimeTable, timeBuckets } from "../src/index";
import { lineFillCards } from "./line-fill";
import type { Section } from "./page";
import { rateOf, seriesOf, walk } from "./sample";

// Lines: revenue by plan with labels at the lines' ends, a single measure against the period
// before it, one series in focus among grey context, a period still running, gaps in the data,
// and lines named in a legend.

const usd = measure("Revenue", { currency: "USD" });
const rate = measure("Conversion", { percent: true, better: "up" });
const count = measure("Signups", { whole: true });

/** Revenue by plan over 23 months; November is still running, a little over half of it in. */
const revenue = (): TimeTable => ({
	x: timeBuckets("2025-01-01", { grain: "month", count: 23, running: true }),
	series: seriesOf(
		23,
		[
			{ label: "Enterprise", slot: 0, from: 21_000, growth: 0.05, noise: 0.07, seed: 7 },
			{ label: "Pro", slot: 1, from: 16_000, growth: 0.035, noise: 0.06, seed: 11 },
			{ label: "Team", slot: 2, from: 14_500, growth: 0.02, noise: 0.08, seed: 3 },
			{ label: "Starter", slot: 3, from: 6000, growth: 0.012, noise: 0.1, seed: 5 },
		].map((part) => ({ ...part, running: 0.55 })),
		usd,
	),
});

/** Daily signups over 91 days, against the 91 before; weekends are quieter. */
function signups(): TimeTable {
	const weekly = (values: readonly (number | null)[]) =>
		values.map((v, i) =>
			v === null ? null : Math.round(v * (i % 7 === 5 || i % 7 === 6 ? 0.62 : 1)),
		);
	const [now] = seriesOf(
		91,
		[{ label: "Signups", slot: 0, from: 320, growth: 0.004, noise: 0.22, seed: 21 }],
		count,
	);
	const before = walk(91, { from: 290, growth: 0.002, noise: 0.2, seed: 22 });
	return {
		x: timeBuckets("2026-08-17", { grain: "day", count: 91 }),
		series:
			now === undefined ? [] : [{ ...now, values: weekly(now.values), previous: weekly(before) }],
	};
}

/** Weekly trial-to-paid conversion by channel; only Referral is climbing. */
const conversion = (): TimeTable => ({
	x: timeBuckets("2026-06-01", { grain: "week", count: 24 }),
	series: seriesOf(
		24,
		["Organic", "Paid search", "Referral", "Partners", "Social", "Email", "Events"].map(
			(label, i) => ({
				label,
				slot: i,
				from: 400 + i * 55,
				growth: i === 2 ? 0.02 : 0.001,
				noise: 0.12,
				seed: 40 + i,
			}),
		),
		rate,
	).map((series) => rateOf(series, 10_000)),
});

/** Weekly active users by platform over 28 weeks: the phones are catching up with the web. */
const platforms = (): TimeTable => ({
	x: timeBuckets("2026-05-04", { grain: "week", count: 28 }),
	series: seriesOf(
		28,
		[
			{ label: "Web", slot: 0, from: 18_000, growth: 0.004, noise: 0.05, seed: 131 },
			{ label: "iOS", slot: 1, from: 9500, growth: 0.022, noise: 0.06, seed: 132 },
			{ label: "Android", slot: 2, from: 8800, growth: 0.016, noise: 0.06, seed: 133 },
		],
		measure("Weekly active users", { whole: true }),
	),
});

/** Daily p95 latency with seven days of no data, one day standing alone between two gaps. */
function gaps(): TimeTable {
	const holes = (i: number) => (i >= 16 && i <= 22 && i !== 19) || i === 33;
	const latency = measure("Latency (ms)", { better: "down" });
	const parts = [
		{ label: "p95 latency", slot: 4, from: 180, growth: 0.003, noise: 0.18, seed: 61 },
	];
	return {
		x: timeBuckets("2026-09-01", { grain: "day", count: 45 }),
		series: seriesOf(45, parts, latency).map((series) => ({
			...series,
			values: series.values.map((v, i) => (holes(i) ? null : v)),
		})),
	};
}

export const lines: Section = {
	title: "Lines",
	lead: "A line is named where it ends, with its last value, so there is no legend to look up unless one is asked for. A period still running is dotted and its dot is hollow: an unfinished month reads as unfinished, not as a fall.",
	cards: [
		{
			title: "Labels at the ends",
			note: "Four plans, no legend. The labels were measured before the plot was sized, and moved apart only as far as they had to be. November is still running.",
			span: 7,
			height: 380,
			draw: (env) =>
				lineChart(
					revenue(),
					{
						title: "Enterprise keeps pulling away from Pro",
						subtitle: "Monthly recurring revenue by plan",
						source: "Sample data",
						events: [{ at: Date.parse("2025-11-10T00:00:00Z"), label: "New pricing" }],
					},
					env,
				),
		},
		{
			title: "Against the period before",
			note: "One series with a wash under it; the 91 days before are the dotted line behind, in the same colour. Over the quarter signups are ahead, but in the last two weeks they are behind, and the line ends below the dotted one. The axis names months, since days would not fit.",
			span: 5,
			height: 380,
			draw: (env) =>
				lineChart(
					signups(),
					{
						title: "Signups lead last quarter, but trail it lately",
						subtitle: "Daily signups, last 91 days against the 91 before",
					},
					env,
				),
		},
		{
			title: "One story, grey context",
			note: "Seven channels, one in focus. Colour is kept for what the chart is about; everything else is grey context. The dashed line is the goal.",
			span: 6,
			height: 340,
			draw: (env) =>
				lineChart(
					conversion(),
					{
						title: "Referral conversion rose from 4.9% to 9% since June",
						subtitle: "Trial to paid, by channel, weekly",
						focus: ["Referral"],
						curve: "smooth",
						references: [{ value: 0.05, label: "Goal" }],
					},
					env,
				),
		},
		{
			title: "Missing is not zero",
			note: "Seven days with no data leave three gaps, and the lone day between the first two is a dot. The line is never drawn across data that is not there.",
			span: 6,
			height: 340,
			draw: (env) =>
				lineChart(
					gaps(),
					{
						title: "Latency is down by nearly half since September 1",
						subtitle: "p95 response time, daily",
						wash: false,
					},
					env,
				),
		},
		{
			title: "Named in a legend",
			note: "Asked for a legend, the chart names its lines in one row above the plot, each name beside its colour, and writes no name or value at the lines' ends.",
			span: 12,
			height: 300,
			draw: (env) =>
				lineChart(
					platforms(),
					{
						title: "iOS has nearly doubled since May, and is closing on the web",
						subtitle: "Weekly active users by platform",
						naming: "legend",
					},
					env,
				),
		},
		...lineFillCards,
	],
};
