import { type Env, type Measure, measure, type Series, type TimeTable } from "../src/index";
import { histogramChart } from "../src/kinds/histogram";
import { multiplesChart } from "../src/kinds/multiples";
import type { Card, Section } from "./page";
import { buckets, stream, walk } from "./time";

// Small multiples and histograms: many series side by side on one scale, and how one measure's
// values are spread, with what they are read against marked on them.

const users = measure("Weekly active users", { whole: true });
const usd = measure("Deal size", { currency: "USD" });

/** Milliseconds, as an axis and a tooltip say them. */
const ms: Measure = {
	label: "Response time",
	tick: (value) => `${new Intl.NumberFormat("en-US").format(value)} ms`,
	text: (value) =>
		`${new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(value)} ms`,
};

const REGIONS: readonly (readonly [string, number, number])[] = [
	["North America", 48_000, 0.012],
	["Western Europe", 21_000, 0.01],
	["UK and Ireland", 12_500, 0.006],
	["Nordics", 6800, 0.018],
	["Latin America", 9400, -0.035],
	["India", 7200, 0.03],
	["Southeast Asia", 5600, 0.022],
	["Japan", 4900, 0.004],
	["Australia and NZ", 4300, 0.008],
];

/** Weekly active users by region, the last week still running. */
function regions(): TimeTable {
	const count = 16;
	const x = buckets("2026-07-27", { grain: "week", count, running: true });
	const series = REGIONS.map(
		([label, from, growth], i): Series => ({
			key: label,
			label,
			slot: i,
			measure: users,
			values: walk(count, { from, growth, noise: 0.06, seed: 200 + i }).map((v, w) =>
				w === count - 1 ? Math.round(v * 0.9) : v,
			),
		}),
	);
	return { x, series };
}

/** A log-normal draw: most values near the middle, a long tail to the right. */
function skewed(count: number, how: { middle: number; spread: number; seed: number }): number[] {
	const next = stream(how.seed);
	return Array.from({ length: count }, () => {
		const normal = Math.sqrt(-2 * Math.log(next() || 1e-9)) * Math.cos(2 * Math.PI * next());
		return Math.round(how.middle * Math.exp(how.spread * normal));
	});
}

/** The value below which a share of the values fall. */
function quantile(values: readonly number[], share: number): number {
	const sorted = values.toSorted((a, b) => a - b);
	return sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))] ?? 0;
}

const TIMES = skewed(1200, { middle: 240, spread: 0.55, seed: 301 });
const DEALS = skewed(420, { middle: 14_000, spread: 0.7, seed: 302 }).map(
	(v) => Math.round(v / 100) * 100,
);

type Make = (span: number, height: number) => Env;

const CARDS: readonly ((card: Make) => Card)[] = [
	(card) => ({
		title: "One scale for every panel",
		note: "Each region gets its own small panel, all on one value axis, so North America's size reads at a glance. Only the left column names the values and only the bottom row names the time.",
		span: 12,
		scene: multiplesChart(
			regions(),
			{
				title: "North America is twice the next region; Latin America is shrinking",
				subtitle: "Weekly active users by region, last 16 weeks. This week so far",
			},
			card(12, 400),
		),
	}),
	(card) => ({
		title: "Each panel on its own scale",
		note: "The same data with shared: false. Every panel names its own ticks and the summary says heights cannot be compared, so the shapes show and the sizes do not.",
		span: 12,
		scene: multiplesChart(
			regions(),
			{
				title: "On their own scales, India climbs fastest and Latin America falls steadily",
				subtitle: "Weekly active users by region, each panel scaled to itself",
				shared: false,
				curve: "smooth",
			},
			card(12, 400),
		),
	}),
	(card) => ({
		title: "A long tail, marked",
		note: "Bins sit on round edges and bars touch. The median and the 95th percentile are dashed grey lines named on the side with more room.",
		span: 6,
		scene: histogramChart(
			TIMES,
			{
				title: "One request in twenty takes over half a second",
				subtitle: "API response times, last hour",
				measure: ms,
				references: [
					{ label: "Median", value: quantile(TIMES, 0.5) },
					{ label: "95th percentile", value: quantile(TIMES, 0.95) },
				],
			},
			card(6, 320),
		),
	}),
	(card) => ({
		title: "A range in focus",
		note: "The bars the highlighted range overlaps keep their colour and the rest turn grey. The summary says what share of deals those bars hold, and where their edges are.",
		span: 6,
		scene: histogramChart(
			DEALS,
			{
				title: "Most new deals land between $5K and $25K",
				subtitle: "Size of deals closed this year",
				measure: usd,
				highlight: [5000, 25_000],
			},
			card(6, 320),
		),
	}),
];

export function multiples(card: Make): Section {
	return {
		title: "Small multiples and histograms",
		lead: "Many series are easier to compare in small panels on one scale than as a tangle of lines on one plot. A histogram shows how one measure's values are spread, with a median or a goal marked on it.",
		cards: CARDS.map((make) => make(card)),
	};
}
