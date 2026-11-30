import { type Measure, measure, type SwarmPoint, swarmChart, type Value } from "../src/index";
import { densityCards } from "./density";
import type { Section } from "./page";
import { skewed, stream } from "./sample";

// Swarms: every account, ticket or deal as its own dot along one measure, piled where values
// are close, so the shape of the spread shows and each thing can still be pointed at.

const FIRST = ["Amber", "Birch", "Cobalt", "Delta", "Ember", "Fjord", "Granite", "Harbor", "Iris"];
const SECOND = ["Labs", "Works", "Freight", "Studio", "Health", "Foods", "Cloud", "Supply", "Bank"];

/** A made-up account's name, the same for the same place every time. */
const nameOf = (i: number) =>
	`${FIRST[i % FIRST.length] ?? ""} ${SECOND[Math.floor(i / FIRST.length) % SECOND.length] ?? ""}${i >= 81 ? ` ${String(Math.floor(i / 81) + 1)}` : ""}`;

const health = measure("Health score", { whole: true, better: "up" });
const nrr = measure("Net revenue retention", { percent: true, better: "up" });
const mrr = measure("MRR", { currency: "USD" });
const hours: Measure = {
	label: "Hours to resolve",
	tick: (v) => `${String(Math.round(v))}h`,
	text: (v) => `${v.toFixed(1)}h`,
	better: "down",
};

/** Account health: most are healthy, a long tail of accounts in trouble, two named in focus. */
function accounts(count: number, seed: number): SwarmPoint<Value>[] {
	const next = stream(seed);
	return Array.from({ length: count }, (_v, i) => {
		const trouble = next() < 0.12;
		const score = trouble ? 8 + next() * 40 : 62 + (next() + next() + next()) * 12;
		return { key: `a${String(i)}`, label: nameOf(i), value: Math.round(score) };
	});
}

/** Support tickets by team: each team's own middle and spread, a long tail to the right. */
const TEAMS = [
	{ group: "Billing", count: 70, middle: 3.2, spread: 0.6 },
	{ group: "Integrations", count: 95, middle: 9, spread: 0.55 },
	{ group: "Onboarding", count: 60, middle: 5, spread: 0.45 },
	{ group: "Platform", count: 80, middle: 14, spread: 0.5 },
	{ group: "Security", count: 25, middle: 7, spread: 0.7 },
];

function tickets(): SwarmPoint<Value>[] {
	return TEAMS.flatMap((team, t) =>
		skewed(team.count, { middle: team.middle * 10, spread: team.spread, seed: 31 + t * 7 }).map(
			(tenths, i) => ({
				key: `${team.group}-${String(i)}`,
				label: `#${String(4100 + t * 200 + i)}`,
				value: Math.min(48, tenths / 10),
				group: team.group,
			}),
		),
	);
}

/** Accounts by plan, net revenue retention against their MRR. */
function retention(): SwarmPoint<Value>[] {
	const next = stream(808);
	const plans = [
		{ group: "Enterprise", count: 34, middle: 1.12, mrr: 18_000 },
		{ group: "Growth", count: 60, middle: 1.03, mrr: 4200 },
		{ group: "Starter", count: 80, middle: 0.94, mrr: 600 },
	];
	return plans.flatMap((plan) =>
		Array.from({ length: plan.count }, (_v, i) => ({
			key: `${plan.group}-${String(i)}`,
			label: nameOf(i + plan.count),
			value: plan.middle + (next() + next() - 1) * 0.22,
			size: Math.round(plan.mrr * (0.3 + next() ** 2 * 2.4)),
			group: plan.group,
		})),
	);
}

/** Deal sizes from many regions: more regions than a short card has rows for, some deals unpriced. */
function deals(): SwarmPoint<Value>[] {
	const regions = [
		"North America",
		"Europe",
		"Asia Pacific",
		"Latin America",
		"Middle East",
		"Africa",
		"Oceania",
	];
	return regions.flatMap((group, r) =>
		skewed(40 - r * 4, { middle: 24_000 - r * 2000, spread: 0.6, seed: 500 + r }).map(
			(value, i) => ({
				key: `${group}-${String(i)}`,
				label: nameOf(i + r * 9),
				value: i % 17 === 5 ? null : value,
				group,
			}),
		),
	);
}

/** Every account by plan: thousands of them, far more than a short card holds one a dot. */
function byPlan(): SwarmPoint<Value>[] {
	const plans = [
		{ group: "Starter", count: 1903, seed: 7 },
		{ group: "Growth", count: 856, seed: 11 },
		{ group: "Enterprise", count: 250, seed: 13 },
	];
	return plans.flatMap((plan) =>
		accounts(plan.count, plan.seed).map((p) => ({
			...p,
			key: `${plan.group}-${p.key}`,
			group: plan.group,
		})),
	);
}

const ACCOUNTS = accounts(240, 61);

export const swarm: Section = {
	title: "Swarms",
	lead: "Every thing as its own dot along one measure, piled where values are close: the shape of the spread at a glance, and still one dot per account to point at. Dots are placed by rule, never by a simulation, and grow or shrink so every pile fits its row.",
	cards: [
		{
			title: "The shape of a spread, every account in it",
			note: "Each dot is one account at its score; only its height moves, to clear the dots before it. The dashed line is the median. The accounts furthest out at each end are named where there is room.",
			span: 12,
			height: 260,
			draw: (env) =>
				swarmChart(
					ACCOUNTS,
					{
						title: "One in nine accounts is in trouble",
						subtitle: "Health score of every active account",
						measure: health,
						label: "ends",
					},
					env,
				),
		},
		{
			title: "One row per team, one axis",
			note: "Each team is a row on the same scale, highest median first, so the slow teams sit at the top and their long tails stay visible. Every ticket keeps its own dot: with a lane over each row for its median's words they would not fit, so the rows give the lanes up, the dashed median lines stay, the line under the axis says what they are, and the summary says each team's median.",
			span: 7,
			height: 360,
			draw: (env) =>
				swarmChart(
					tickets(),
					{
						title: "Platform tickets take four times as long",
						subtitle: "Hours to resolve each ticket closed in October",
						measure: hours,
					},
					env,
				),
		},
		{
			title: "Sized, and coloured by row",
			note: "A dot's area is in proportion to the account's MRR, from zero up to the largest account's: the smallest accounts share the least size, so a pointer can still find them. Two grey dots under the axis key the sizes. Each plan wears its own colour because it was asked to; the names at the left still say which is which.",
			span: 5,
			height: 360,
			draw: (env) =>
				swarmChart(
					retention(),
					{
						title: "Enterprise retains, Starter leaks",
						subtitle: "Net revenue retention by account, sized by MRR",
						measure: nrr,
						size: mrr,
						colors: "group",
					},
					env,
				),
		},
		{
			title: "Focus on a few",
			note: "The accounts in focus keep the colour and a dot of their own; each is named where its name fits beside its dot, and the tooltip and the summary name every one. Every other is grey context.",
			span: 6,
			height: 220,
			draw: (env) =>
				swarmChart(
					ACCOUNTS,
					{
						title: "Where this quarter's renewals stand",
						measure: health,
						focus: ["a3", "a40", "a118"],
						slot: 1,
					},
					env,
				),
		},
		{
			title: "Rows left out, values missing",
			note: "Seven regions do not fit a short card: the first are drawn and the rest are named under the axis. Deals with no price have no dot: they are counted under the axis, and the summary and the reader's table name them. Each deal keeps its own dot because the rows give up the median's words for the room; the dashed lines still mark each median, the line under the axis says so, and the summary names it.",
			span: 6,
			height: 220,
			draw: (env) => swarmChart(deals(), { title: "Deal size by region", measure: mrr }, env),
		},
		{
			title: "Three thousand accounts, a handful a dot",
			note: "Too many for one dot each even at the smallest size, so each dot stands for up to the same number of accounts in every row, never further apart than a dot is wide, at the middle of their scores, and the line under the axis says how many. A ring holds fewer, drawn no larger than a full dot: the accounts in trouble lie too far apart to share a dot, so the tail is rings where it lies. Rows take the height their piles need.",
			span: 12,
			height: 260,
			draw: (env) =>
				swarmChart(
					byPlan(),
					{
						title: "Starter accounts carry most of the trouble",
						subtitle: "Health score of every active account, by plan",
						measure: health,
						unit: "accounts",
					},
					env,
				),
		},
		...densityCards,
	],
};
