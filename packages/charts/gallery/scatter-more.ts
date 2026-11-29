import { measure, type ScatterPoint, scatterChart, type Value } from "../src/index";
import type { Section } from "./page";
import { stream } from "./sample";

// Scatters that do more: a fitted line through a cloud of accounts, a smooth fit that follows a
// bend, features drawn as their own pictures in named corners, and the same two measures in a
// small panel for each region, one region too small to fit. Every name and number here is
// invented, and every picture is drawn here as a coloured square with two letters.

const usage = measure("Weekly active share", { percent: true });
const kept = measure("Kept after a year", { percent: true, better: "up" });

/** A normal-ish wobble from a stream: the sum of three draws, centred on nothing. */
const wobble = (next: () => number) => next() + next() + next() - 1.5;

/** Accounts whose retention rises with how much of each team uses the product every week. */
function accounts(): ScatterPoint<Value>[] {
	const next = stream(5150);
	return Array.from({ length: 214 }, (_v, i): ScatterPoint<Value> => {
		const share = 0.08 + next() ** 0.8 * 0.84;
		const year = Math.min(0.99, Math.max(0.2, 0.42 + share * 0.5 + wobble(next) * 0.12));
		return { label: `Account ${String(i + 1)}`, x: share, y: year };
	});
}

const discount = measure("Discount offered", { percent: true });
const accepted = measure("Accepted the offer", { percent: true, better: "up" });

/** Offers: acceptance climbs with the discount and levels off past about a third. */
function offers(): ScatterPoint<Value>[] {
	const next = stream(808);
	return Array.from({ length: 360 }, (_v, i): ScatterPoint<Value> => {
		const off = Math.round(next() * 60) / 100;
		const rate = 0.62 * (1 - Math.exp(-off / 0.14)) + wobble(next) * 0.07;
		return { label: `Offer ${String(i + 1)}`, x: off, y: Math.max(0, rate) };
	});
}

/** A picture drawn here: a square of a colour with two letters on it, as a logo might be. */
function badge(letters: string, color: string): string {
	const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 44 44'><rect width='44' height='44' fill='${color}'/><text x='22' y='29' font-family='sans-serif' font-size='18' font-weight='700' fill='white' text-anchor='middle'>${letters}</text></svg>`;
	return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

const reach = measure("Accounts that tried it", { percent: true });
const stay = measure("Still using it after 90 days", { percent: true, better: "up" });

/** Features by how many accounts tried each and how many kept using it. */
const FEATURES: readonly ScatterPoint<Value>[] = [
	{ label: "Saved views", x: 0.71, y: 0.64, image: badge("SV", "#3b6fd4") },
	{ label: "Alerts", x: 0.58, y: 0.71, image: badge("AL", "#d4573b") },
	{ label: "Exports", x: 0.82, y: 0.31, image: badge("EX", "#2f9e6e") },
	{ label: "Comments", x: 0.44, y: 0.22, image: badge("CO", "#8a5cc7") },
	{ label: "Scheduled reports", x: 0.19, y: 0.77, image: badge("SR", "#c79a2e") },
	{ label: "Shared links", x: 0.66, y: 0.48, image: badge("SL", "#2e8fb3") },
	{ label: "Custom fields", x: 0.27, y: 0.58, image: badge("CF", "#b33e7a") },
	{ label: "Templates", x: 0.36, y: 0.35, image: badge("TE", "#5e7a2e") },
	{ label: "Mobile app", x: 0.12, y: 0.18, image: badge("MA", "#6b6b6b") },
	{ label: "Single sign-on", x: 0.23, y: 0.86, image: badge("SS", "#1f5f8b") },
	{ label: "Audit log", x: 0.09, y: 0.62 },
	{ label: "Dark mode", x: 0.77, y: 0.56, image: "http://example.com/never-drawn.png" },
];

const seats = measure("Seats", { whole: true });
const spend = measure("Monthly spend", { currency: "USD" });

/** Regions, each with its own count of accounts: the last too few for a line of its own. */
const REGIONS = [
	{ name: "North America", count: 64, price: 31 },
	{ name: "Western Europe", count: 48, price: 27 },
	{ name: "Asia Pacific", count: 36, price: 22 },
	{ name: "Latin America and the Caribbean", count: 22, price: 18 },
	{ name: "Nordics", count: 7, price: 34 },
] as const;

/** Accounts by seats and spend, in each region; a few with no spend yet. */
function regional(): ScatterPoint<Value>[] {
	const next = stream(31337);
	return REGIONS.flatMap(({ name, count, price }) =>
		Array.from({ length: count }, (_v, i): ScatterPoint<Value> => {
			const seat = Math.round(4 + next() ** 1.6 * 240);
			const paid = i % 17 === 5 ? null : Math.round(seat * price * (0.7 + next() * 0.6));
			return { label: `${name} ${String(i + 1)}`, x: seat, y: paid, group: name };
		}),
	);
}

export const scatterMoreCards: Section["cards"] = [
	{
		title: "A line through the cloud",
		note: "A least-squares line, in ink since the points fall into no groups, running only from the least share to the most. Under the chart: how many points it was fitted to and their r. The sentence about the link is said only because 214 points carry it: twelve points this loose would get no clear link.",
		span: 6,
		height: 340,
		draw: (env) =>
			scatterChart(
				accounts(),
				{
					title: "Teams that use it weekly keep it",
					subtitle: "Accounts by weekly active share and retention after a year",
					x: usage,
					y: kept,
					fit: "line",
					named: [],
				},
				env,
			),
	},
	{
		title: "A smooth fit that follows a bend",
		note: "A smooth fit is a straight line fitted at each place to the nearest half of the points, nearer ones weighed more. It climbs steeply and levels off past about a third, where a single line would cut across the bend. No r: r belongs to a straight line.",
		span: 6,
		height: 340,
		draw: (env) =>
			scatterChart(
				offers(),
				{
					title: "Past a third off, a bigger discount wins few more",
					subtitle: "Offers by discount and acceptance",
					x: discount,
					y: accepted,
					fit: "smooth",
					named: [],
				},
				env,
			),
	},
	{
		title: "Named corners, pictures as marks",
		note: "Each feature is drawn as its own picture over a dot of its colour, ringed in a hairline of it. One feature has no picture and is a plain dot; one has an address a chart never draws from (http:), so its dot stands. The dashed lines are the medians, and the summary counts the features in each named corner.",
		span: 12,
		height: 400,
		draw: (env) =>
			scatterChart(
				FEATURES,
				{
					title: "Scheduled reports and single sign-on are tried by few and kept by most",
					subtitle: "Features by reach and 90-day retention",
					x: reach,
					y: stay,
					corners: {
						topLeft: "Hidden gems",
						topRight: "Core",
						bottomLeft: "Niche",
						bottomRight: "Tried and left",
					},
					references: {
						x: [{ value: 0.4, label: "Median" }],
						y: [{ value: 0.52, label: "Median" }],
					},
					named: "all",
				},
				env,
			),
	},
	{
		title: "A panel for each region",
		note: "The same two measures in a small panel for each region, all on one scale both ways: only the left column writes the spend and only the lowest panels the seats. Each panel has its own line and its r beside its count. The Nordics have six accounts with a spend, too few for a line, and the note under the chart says so. Some accounts have no spend yet and are counted in the summary.",
		span: 12,
		// The height its five panels ask for in one row at this width.
		height: 260,
		draw: (env) =>
			scatterChart(
				regional(),
				{
					title: "Spend follows seats in every region",
					x: seats,
					y: spend,
					panels: true,
					fit: "line",
					named: [],
				},
				env,
			),
	},
];
