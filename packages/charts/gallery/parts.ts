import { measure, partsChart } from "../src/index";
import type { Section } from "./page";
import { underCards } from "./under";

// Parts of a whole: how a total splits, drawn as one bar of segments with the labels on the
// parts. The data is a made-up subscription business.

const cancels = measure("Cancellations", { whole: true });
const revenue = measure("Revenue", { currency: "USD" });
const visits = measure("Visits", { whole: true });
const hours = measure("Support hours", { whole: true });

export const parts: Section = {
	title: "Parts of a whole",
	lead: "Where another library draws a pie, this one draws one bar cut into parts: lengths along one line read more truly than angles, and each label sits on its part. Labels that would collide slide apart and are tied to their part by a thin leader.",
	cards: [
		{
			title: "Labels on the parts",
			note: "Every part is named over its own segment, its share the weighty number and its value muted. Labels that slide apart to make room keep their order, and a thin tick ties each to its segment. The total sits under the right end.",
			span: 7,
			height: 150,
			draw: (env) =>
				partsChart(
					[
						{ label: "Too expensive", value: 1240 },
						{ label: "Missing features", value: 590 },
						{ label: "Switched tools", value: 410 },
						{ label: "Not using it", value: 280 },
						{ label: "Bugs", value: 170 },
					],
					{
						title: "Price drives almost half of cancellations",
						subtitle: "Reasons given at cancel, last 90 days",
						measure: cancels,
					},
					env,
				),
		},
		{
			title: "By value",
			note: "Sorted largest first. With too little height for a second line, the labels give up their values and keep their shares; a pointer still finds every value.",
			span: 5,
			height: 150,
			draw: (env) =>
				partsChart(
					[
						{ label: "Starter", value: 42_300 },
						{ label: "Growth", value: 118_900 },
						{ label: "Scale", value: 206_400 },
						{ label: "Enterprise", value: 331_000 },
					],
					{ title: "Revenue by plan", subtitle: "October", measure: revenue, sort: "value" },
					env,
				),
		},
		{
			title: "Many small parts",
			note: "Past the palette's six colours, the smallest sources fold into Other, which says how many it holds. Labels with no room over their own segment go up a line, and a leader drops from each to the middle of its segment without crossing another.",
			span: 7,
			height: 170,
			draw: (env) =>
				partsChart(
					[
						{ label: "Organic search", value: 48_200 },
						{ label: "Direct", value: 21_900 },
						{ label: "Referral", value: 9400 },
						{ label: "Paid search", value: 7600 },
						{ label: "Newsletter", value: 3100 },
						{ label: "Social", value: 2300 },
						{ label: "Partners", value: 640 },
						{ label: "Podcasts", value: 210 },
						{ label: "Events", value: 120 },
					],
					{ title: "Where visits came from", subtitle: "Last 30 days", measure: visits },
					env,
				),
		},
		{
			title: "Missing and below zero",
			note: "Phone was not tracked, so it has no segment rather than a zero one: its row says it is not in the shares. A negative part has no length in a whole, so it is not drawn, and the shares are of the channels above zero, as a pointer is told. No total is written: the parts drawn are not the whole.",
			span: 5,
			height: 170,
			draw: (env) =>
				partsChart(
					[
						{ label: "Email", value: 412 },
						{ label: "Chat", value: 389 },
						{ label: "Phone", value: null },
						{ label: "Community", value: 96 },
						{ label: "Adjustments", value: -24 },
					],
					{ title: "Support hours by channel", subtitle: "This week", measure: hours },
					env,
				),
		},
		{
			title: "A narrow box",
			note: "With no room for labels over the bar, the bar stands alone with a row for every part under it: swatch, name, value and share, the numbers in columns.",
			span: 3,
			height: 210,
			draw: (env) =>
				partsChart(
					[
						{ label: "Too expensive", value: 1240 },
						{ label: "Missing features", value: 590 },
						{ label: "Switched tools", value: 410 },
						{ label: "Not using it", value: 280 },
						{ label: "Bugs", value: 170 },
					],
					{ title: "Why customers cancel", measure: cancels },
					env,
				),
		},
		...underCards,
	],
};
