import {
	type Env,
	gridChart,
	type Measure,
	measure,
	statChart,
	type TimeTable,
	timeBuckets,
} from "../src/index";
import { barOptionsCards } from "./bars-options";
import { calendarCards } from "./calendar";
import { densityCards } from "./density";
import { intervalCards } from "./interval";
import { lineFillCards } from "./line-fill";
import { multcolsCards } from "./multcols";
import type { Section } from "./page";
import { ringsCards } from "./rings";
import { rateOf, seriesOf, stream } from "./sample";
import { scatterMoreCards } from "./scatter-more";
import { shadeCards } from "./shade";
import { slopeCards } from "./slope";
import { underCards } from "./under";

// Stats and a cohort grid: the top of a dashboard, and retention by cohort.

/**
 * How a stat's course wanders, in its own measure; `scale` divides the walk, for a rate; `points`
 * writes a share's change.
 */
type Course = {
	measure: Measure;
	from: number;
	growth: number;
	seed: number;
	scale?: number;
	points?: (change: number) => string;
};

/** Twelve months of a stat's course, the last still running, in the stat's own measure. */
function courseOf(how: Course): TimeTable {
	const [series] = seriesOf(
		12,
		[{ label: how.measure.label, slot: 0, ...how, noise: 0.05, running: 0.6 }],
		how.measure,
	);
	return {
		x: timeBuckets("2025-12-01", { grain: "month", count: 12, running: true }),
		series: series === undefined ? [] : [rateOf(series, how.scale ?? 1)],
	};
}

/**
 * A stat drawn over its course: its number is the last whole month's, read against the month
 * before, so the number, its change and the line under it are one set of data.
 */
function stat(title: string, how: Course, env: Env) {
	const course = courseOf(how);
	const values = course.series[0]?.values ?? [];
	const [against = null, value = null] = values.slice(-3, -1);
	return statChart(
		course,
		{
			title,
			measure: how.measure,
			value,
			against,
			againstLabel: "last month",
			...(how.points === undefined ? {} : { points: how.points }),
		},
		env,
	);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** Sixteen monthly cohorts, newest first: July 2025 to October 2026. */
const COHORTS = Array.from({ length: 16 }, (_v, i) => {
	const month = 6 + 15 - i;
	return `${MONTHS[month % 12] ?? ""} ${String(2025 + Math.floor(month / 12))}`;
});
const AGES = 12;

/** Retention by cohort, newest first: each cohort has one month more than the one above it. */
function cohorts() {
	const next = stream(17);
	const values = COHORTS.map((_row, r) =>
		Array.from({ length: AGES }, (_v, c) => {
			if (c > r) return null;
			if (c === 0) return 1;
			const base = 0.86 * 0.93 ** c + (COHORTS.length - r) * 0.008;
			return Math.max(0.2, Math.min(0.99, base + (next() - 0.5) * 0.04));
		}),
	);
	return {
		rows: COHORTS.map((label) => ({ label })),
		columns: Array.from({ length: AGES }, (_m, i) => ({ label: `Month ${String(i)}` })),
		values,
		sizes: COHORTS.map(() => String(Math.round(300 + next() * 260))),
	};
}

const usd = measure("Monthly recurring revenue", { currency: "USD", better: "up" });
const churn = measure("Monthly churn", { percent: true, better: "down" });
const customers = measure("Active customers", { whole: true });
const nps = measure("Net promoter score", { better: "up" });
/** A change in a share, in points: the arrow says which way. */
const points = (change: number) => `${(Math.abs(change) * 100).toFixed(1)} pts`;
const grid = cohorts();

export const tiles: Section = {
	title: "Stats and grids",
	lead: "A number is shown beside what it is read against. The change is coloured by what is good for the measure, so a fall in churn is green, and is said with an arrow as well as a colour.",
	cards: [
		{
			title: "Up is good",
			note: "A number, its change and its course. Revenue rose and up is better, so the change is green. The month still running is left out: a stat has no room to explain an unfinished point.",
			span: 3,
			height: 170,
			draw: (env) =>
				stat(
					"Monthly recurring revenue",
					{ measure: usd, from: 182_000, growth: 0.012, seed: 5 },
					env,
				),
		},
		{
			title: "Down is good",
			note: "Churn fell, so the change is green: the measure says which way is better. Churn is a share, so its change is written in points, never as a percent of a percent.",
			span: 3,
			height: 170,
			draw: (env) =>
				stat(
					"Monthly churn",
					{ measure: churn, from: 4200, growth: -0.014, seed: 2, scale: 100_000, points },
					env,
				),
		},
		{
			title: "Neither way is better",
			note: "A count of customers does not say which way is good, so its change stays in ink. The course fills its box: a stat shows shape, so its axis does not start at zero.",
			span: 3,
			height: 170,
			draw: (env) =>
				stat("Active customers", { measure: customers, from: 2900, growth: 0.008, seed: 13 }, env),
		},
		{
			title: "Worse, and it says so",
			note: "A fall in a measure where up is good is red, with a down arrow.",
			span: 3,
			height: 170,
			draw: (env) =>
				stat("Net promoter score", { measure: nps, from: 52, growth: -0.006, seed: 3 }, env),
		},
		{
			title: "Retention by cohort",
			note: "One hue, light to dark. Every cell says its number, since every number fits (were one too narrow, none would); months a cohort has not reached are empty outlines, never drawn as zero or as a pale cell. Sixteen cohorts are more than fit: the oldest are left out, and the last line says how many. Under it, a legend gives the range the shades run between, and the word over the columns says what they count.",
			span: 12,
			height: 380,
			draw: (env) =>
				gridChart(
					grid,
					{
						title: "Newer cohorts are keeping more of their customers",
						subtitle:
							"Share of each month's new customers still active, by months since they joined",
						measure: measure("Retention", { percent: true, better: "up" }),
						rowTitle: "Cohort",
						columnTitle: "Months since joining",
						sizes: grid.sizes,
						sizeTitle: "Size",
						range: [0.3, 1],
						slot: 0,
					},
					env,
				),
		},
		...intervalCards,
		...lineFillCards,
		...slopeCards,
		...underCards,
		...calendarCards,
		...shadeCards,
		...multcolsCards,
		...barOptionsCards,
		...densityCards,
		...scatterMoreCards,
		...ringsCards,
	],
};
