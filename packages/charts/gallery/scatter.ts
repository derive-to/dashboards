import { type Env, type Measure, measure } from "../src/index";
import { type DumbbellRow, dumbbellChart } from "../src/kinds/dumbbell";
import { type ScatterPoint, scatterChart } from "../src/kinds/scatter";
import type { Card, Section } from "./page";
import { stream } from "./time";

// Scatters and dumbbells: things placed by two measures, so a reader sees how the measures move
// together and which things stand apart; and each thing's value then and now, so a reader sees
// what moved and whether it moved the right way.

const FIRST = ["Amber", "Birch", "Cobalt", "Delta", "Ember", "Fjord", "Granite", "Harbor"];
const SECOND = ["Labs", "Works", "Freight", "Studio", "Health", "Foods", "Cloud", "Supply"];

const PLANS = [
	{ plan: "Starter", slot: 3, seats: [3, 18], price: 14 },
	{ plan: "Team", slot: 2, seats: [15, 90], price: 22 },
	{ plan: "Enterprise", slot: 0, seats: [70, 420], price: 31 },
] as const;

/** An invented account name for the account at a place: two words that never repeat. */
const nameOf = (i: number) =>
	`${FIRST[i % FIRST.length] ?? ""} ${SECOND[Math.floor(i / FIRST.length) % SECOND.length] ?? ""}`;

/** Accounts of each plan: seats, monthly revenue near the plan's price, tickets with size. */
function accounts(): ScatterPoint[] {
	const next = stream(4242);
	const made = PLANS.flatMap(({ plan, slot, seats, price }, p) =>
		Array.from({ length: [16, 14, 10][p] ?? 0 }, (_v, i): ScatterPoint => {
			const seat = Math.round(seats[0] + (seats[1] - seats[0]) * next() ** 1.4);
			const revenue = Math.round(seat * price * (0.8 + next() * 0.4));
			const tickets = Math.round(seat ** 0.6 * (0.6 + next() * 0.8));
			return { label: nameOf(p * 16 + i), x: seat, y: revenue, size: tickets, group: plan, slot };
		}),
	);
	return [
		...made,
		{ label: "Juniper Bank", x: 380, y: 4100, size: 41, group: "Enterprise", slot: 0 },
		{ label: "Kite Logistics", x: 86, y: 1650, size: 96, group: "Team", slot: 2 },
	];
}

/** Accounts by how many days they took to build a first dashboard, and the seats in use. */
function onboarding(): ScatterPoint[] {
	const next = stream(977);
	return Array.from({ length: 36 }, (_v, i): ScatterPoint => {
		const days = Math.round(1 + next() ** 1.6 * 40);
		const used = Math.min(0.98, Math.max(0.12, 0.92 - days * 0.014 + (next() - 0.5) * 0.3));
		return { label: nameOf(i + 5), x: days, y: Math.round(used * 100) / 100 };
	});
}

const RETENTION: readonly DumbbellRow[] = [
	{ label: "Starter", from: 0.71, to: 0.74 },
	{ label: "Team", from: 0.83, to: 0.88 },
	{ label: "Scale", from: 0.86, to: 0.84 },
	{ label: "Enterprise", from: 0.93, to: 0.95 },
	{ label: "Education", from: 0.78, to: 0.69 },
	{ label: "Nonprofit", from: 0.8, to: 0.82 },
];

const RESPONSE: readonly DumbbellRow[] = [
	{ label: "North America", from: 6.4, to: 3.1 },
	{ label: "Western Europe", from: 7.9, to: 4.6 },
	{ label: "Nordics", from: 5.2, to: 5.6 },
	{ label: "Asia Pacific", from: 14.8, to: 9.3 },
	{ label: "Latin America", from: 11.2, to: 12.5 },
	{ label: "Middle East", from: null, to: 8.1 },
];

/** A change in a share, in percentage points: "+5 pts", "−9 pts". */
const inPoints = (change: number) => {
	const size = Math.round(Math.abs(change) * 100);
	const sign = size === 0 ? "" : change > 0 ? "+" : "−";
	return `${sign}${String(size)} pts`;
};

const hours: Measure = {
	label: "First response time",
	tick: (v) => `${String(Math.round(v))}h`,
	text: (v) => `${v.toFixed(1)}h`,
	better: "down",
};

/** The middle of some values. */
function median(values: readonly number[]): number {
	const sorted = values.toSorted((a, b) => a - b);
	const mid = Math.floor(sorted.length / 2);
	return sorted.length % 2 === 1
		? (sorted[mid] ?? 0)
		: ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

/** Onboarding read against its medians on both axes. */
function onboardingCard(card: Make): Card {
	const points = onboarding();
	const middle = (values: readonly number[]) => [{ value: median(values), label: "Median" }];
	return {
		title: "Read against the middle",
		note: "Dashed grey lines mark the median on each axis, so every dot is read against the typical account. One colour: there are no groups to tell apart.",
		span: 5,
		scene: scatterChart(
			points,
			{
				title: "Slow starters use fewer of their seats",
				subtitle: "Days to a first dashboard against share of seats in use",
				x: measure("Days to first dashboard", { whole: true }),
				y: measure("Seats in use", { percent: true }),
				references: { x: middle(points.map((p) => p.x)), y: middle(points.map((p) => p.y)) },
			},
			card(5, 400),
		),
	};
}

type Make = (span: number, height: number) => Env;

const CARDS: readonly ((card: Make) => Card)[] = [
	(card) => ({
		title: "Sized, grouped, named where it fits",
		note: "Each dot's area is its ticket count, capped at the 95th percentile so one heavy account does not shrink the rest. Only the notable dots are named, and a name never covers a dot.",
		span: 7,
		scene: scatterChart(
			accounts(),
			{
				title: "Juniper Bank pays far less than its seats suggest",
				subtitle: "Accounts by seats and monthly revenue, sized by support tickets",
				x: measure("Seats", { whole: true }),
				y: measure("Monthly revenue", { currency: "USD" }),
				size: measure("Support tickets", { whole: true }),
			},
			card(7, 400),
		),
	}),
	onboardingCard,
	(card) => ({
		title: "Then and now, good or bad",
		note: "The hollow dot is last year, the filled dot this year. Green where retention rose, red where it fell, and the arrow says the same without colour. A pointer reads the change in points, not as a share.",
		span: 6,
		scene: dumbbellChart(
			RETENTION,
			{
				title: "Education is the one plan losing ground",
				subtitle: "Net revenue retention by plan, last year and this year",
				measure: measure("Net revenue retention", { percent: true, better: "up" }),
				fromLabel: "Last year",
				toLabel: "This year",
				sort: "change",
				points: inPoints,
			},
			card(6, 300),
		),
	}),
	(card) => ({
		title: "When lower is better",
		note: "Response time is better when it falls, so a shorter bar to the left is green. A region with no figure last year shows only this year's dot, with no bar.",
		span: 6,
		scene: dumbbellChart(
			RESPONSE,
			{
				title: "Asia Pacific answers five and a half hours sooner",
				subtitle: "Median first response time by region, last year and this year",
				measure: hours,
				fromLabel: "Last year",
				toLabel: "This year",
			},
			card(6, 300),
		),
	}),
];

export function scatter(card: Make): Section {
	return {
		title: "Scatters and dumbbells",
		lead: "Two measures at once. A scatter places each thing by both and names only the dots worth naming, beside them and never over another. A dumbbell shows each thing then and now, coloured by whether it moved the way the measure wants.",
		cards: CARDS.map((make) => make(card)),
	};
}
