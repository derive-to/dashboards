import { type Env, gridChart, measure, statTile, type TimeTable } from "../src/index";
import type { Card, Section } from "./page";
import { buckets, stream, walk } from "./time";

// Stat tiles and a cohort grid: the top of a dashboard, and retention by cohort.

function course(how: { from: number; growth: number; seed: number; label: string }): TimeTable {
	const x = buckets("2026-08-24", { grain: "week", count: 12, running: true });
	const values = walk(12, { from: how.from, growth: how.growth, noise: 0.08, seed: how.seed });
	return {
		x,
		series: [
			{
				key: how.label,
				label: how.label,
				slot: 0,
				measure: measure(how.label),
				values: values.map((v, i) => (i === 11 ? Math.round(v * 0.6) : v)),
			},
		],
	};
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct"];

/** Retention by cohort: each cohort has one month fewer than the one before it. */
function cohorts() {
	const next = stream(17);
	const rows = MONTHS.map((m) => `${m} 2026`);
	const values = rows.map((_row, r) =>
		Array.from({ length: MONTHS.length }, (_v, c) => {
			if (c > MONTHS.length - 1 - r) return null;
			if (c === 0) return 1;
			const base = 0.86 * 0.93 ** c + r * 0.006;
			return Math.max(0.2, Math.min(0.99, base + (next() - 0.5) * 0.04));
		}),
	);
	return {
		rows,
		columns: MONTHS.map((_m, i) => (i === 0 ? "Month 0" : String(i))),
		values,
		sizes: rows.map(() => String(Math.round(300 + next() * 260))),
	};
}

const usd = measure("MRR", { currency: "USD" });
const churn = measure("Churn", { percent: true, better: "down" });
const count = measure("Active customers", { whole: true });
const nps = measure("NPS", { better: "up" });
const grid = cohorts();
type Make = (span: number, height: number) => Env;

const CARDS: readonly ((card: Make) => Card)[] = [
	(card) => ({
		title: "Up is good",
		note: "A number, its change and its course. The week still running is left out: a tile has no room to explain an unfinished point.",
		span: 3,
		scene: statTile(
			course({ from: 182_000, growth: 0.012, seed: 5, label: "MRR" }),
			{
				label: "Monthly recurring revenue",
				measure: usd,
				value: 214_600,
				before: 201_900,
				beforeLabel: "vs last month",
			},
			card(3, 170),
		),
	}),
	(card) => ({
		title: "Down is good",
		note: "Churn fell, so the change is green: the measure says which way is better.",
		span: 3,
		scene: statTile(
			course({ from: 420, growth: -0.014, seed: 9, label: "Churn" }),
			{
				label: "Monthly churn",
				measure: churn,
				value: 0.031,
				before: 0.036,
				beforeLabel: "vs last month",
			},
			card(3, 170),
		),
	}),
	(card) => ({
		title: "A count",
		note: "The course fills its box: a tile shows shape, so its axis does not start at zero.",
		span: 3,
		scene: statTile(
			course({ from: 2900, growth: 0.008, seed: 13, label: "Customers" }),
			{
				label: "Active customers",
				measure: count,
				value: 3184,
				before: 3120,
				beforeLabel: "vs last month",
			},
			card(3, 170),
		),
	}),
	(card) => ({
		title: "Worse, and it says so",
		note: "A fall in a measure where up is good is red, with a down arrow.",
		span: 3,
		scene: statTile(
			course({ from: 52, growth: -0.006, seed: 3, label: "NPS" }),
			{
				label: "Net promoter score",
				measure: nps,
				value: 41,
				before: 46,
				beforeLabel: "vs last quarter",
			},
			card(3, 170),
		),
	}),
	(card) => ({
		title: "Retention by cohort",
		note: "One hue, light to dark. A cell says its number because the number fits; months a cohort has not reached are left empty, never drawn as zero.",
		span: 12,
		scene: gridChart(
			grid,
			{
				title: "Newer cohorts are keeping more of their customers",
				subtitle: "Share of each month's new customers still active, by months since they joined",
				measure: measure("Retention", { percent: true, better: "up" }),
				rowTitle: "Cohort",
				sizes: grid.sizes,
				sizeTitle: "Size",
				range: [0.3, 1],
				slot: 0,
			},
			card(12, 380),
		),
	}),
];

export function tiles(card: Make): Section {
	return {
		title: "Tiles and grids",
		lead: "A number is shown beside what it is read against. The change is coloured by what is good for the measure, so a fall in churn is green, and is said with an arrow as well as a colour.",
		cards: CARDS.map((make) => make(card)),
	};
}
