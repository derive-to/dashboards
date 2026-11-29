import { measure, type PartRow, partsChart } from "../src/index";
import type { Section } from "./page";

// A parts bar with its names under it, for a bar that sits right below a headline, and the
// leaders of names that had to move drawn in their part's colour, over the bar and under it:
// a clean one, names that collide, a tail of small parts, and a tile with long names, a sliver
// and parts with no segment. Every name and number here is invented.

const tickets = measure("Tickets", { whole: true });
const seats = measure("Seats", { whole: true });
const signups = measure("Signups", { whole: true });
const hours = measure("Support hours", { whole: true });

const CLOSED: readonly PartRow[] = [
	{ label: "Solved by the docs", value: 1840 },
	{ label: "Answered by an agent", value: 1120 },
	{ label: "Escalated", value: 620 },
	{ label: "Refunded", value: 480 },
	{ label: "Still open", value: 340 },
];

const PLANS: readonly PartRow[] = [
	{ label: "Enterprise", value: 5200 },
	{ label: "Business", value: 1340 },
	{ label: "Team", value: 610 },
	{ label: "Starter", value: 280 },
	{ label: "Free", value: 520 },
];

const SOURCES: readonly PartRow[] = [
	{ label: "Organic search", value: 38_400 },
	{ label: "Direct", value: 17_200 },
	{ label: "Referral", value: 8100 },
	{ label: "Paid search", value: 6300 },
	{ label: "Newsletter", value: 2900 },
	{ label: "Social", value: 1700 },
	{ label: "Partners", value: 520 },
	{ label: "Podcasts", value: 180 },
	{ label: "Events", value: 90 },
];

const CHANNELS: readonly PartRow[] = [
	{ label: "Email and the shared inbox", value: 412 },
	{ label: "Chat", value: 389 },
	{ label: "Phone", value: null },
	{ label: "Community forum moderation", value: 96 },
	{ label: "Docs", value: 3 },
	{ label: "Adjustments", value: -24 },
];

export const underCards: Section["cards"] = [
	{
		title: "Names under the bar",
		note: "Asked for its names under, the bar stands right below the headline and the same labels are set mirrored beneath it: a name, and under it its share and value. A label that stands by its segment is tied to it by a thin grey tick from the bar's lower edge. The total sits under the labels, at the right end.",
		span: 7,
		height: 150,
		draw: (env) =>
			partsChart(
				CLOSED,
				{
					title: "Four in ten tickets never reach an agent",
					subtitle: "How tickets were closed, last 30 days",
					measure: tickets,
					names: "under",
				},
				env,
			),
	},
	{
		title: "A moved name's leader, in its part's colour",
		note: "Names over the bar, as before. Where a name has to move away from its segment, past other names, its leader turns across and is drawn in the part's own colour, a little heavier, so the eye follows it back to the right segment. A leader that runs straight stays a grey hairline. The words stay in ink.",
		span: 5,
		height: 190,
		draw: (env) =>
			partsChart(PLANS, { title: "Seats by plan", subtitle: "This quarter", measure: seats }, env),
	},
	{
		title: "Many small parts, named under",
		note: "The steps are the same under the bar as over it: one line of names, then two, then short names, then rows. Here the names with no room next to the bar go down a line, and each coloured leader runs from the bar's lower edge to its name without crossing another. Past the palette's six colours the smallest sources fold into Other, whose leader is Other's grey.",
		span: 7,
		height: 200,
		draw: (env) =>
			partsChart(
				SOURCES,
				{
					title: "Where signups came from",
					subtitle: "Last 30 days",
					measure: signups,
					names: "under",
				},
				env,
			),
	},
	{
		title: "A tile, with long names and parts with no segment",
		note: "A long name is cut, and a pointer on it reads it whole. Docs is a sliver at the bar's right end, and its leader still finds it. Phone was not tracked and Adjustments is below zero: neither has a segment, so each is a row under the labels that says why, and no total is written.",
		span: 5,
		height: 250,
		draw: (env) =>
			partsChart(
				CHANNELS,
				{
					title: "Support hours by channel",
					subtitle: "This week",
					measure: hours,
					names: "under",
				},
				env,
			),
	},
];
