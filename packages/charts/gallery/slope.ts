import { type DumbbellRow, measure, slopeChart, type Value } from "../src/index";
import { intervalCards } from "./interval";
import type { Section } from "./page";

// Slope charts: the order then and the order now, a line a row between its two places. The
// sample data is invented: regions by revenue over two quarters, and features by weekly users
// before and after a redesign.

const revenue = measure("Revenue", { currency: "USD", better: "up" });
const users = measure("Weekly users", { whole: true });

/** Twenty regions' revenue last quarter and this: one is in last quarter only, one in this only. */
const REGIONS: readonly DumbbellRow<Value>[] = [
	{ label: "North coast", from: 62_400, to: 44_100 },
	{ label: "Lake district", from: 58_900, to: 61_200 },
	{ label: "High plains", from: 55_300, to: 57_800 },
	{ label: "River delta", from: 51_700, to: 39_600 },
	{ label: "Eastern shore", from: 49_200, to: 52_900 },
	{ label: "Old harbour", from: 47_800, to: 47_800 },
	{ label: "Midlands", from: 45_100, to: 48_300 },
	{ label: "Western isles", from: 43_600, to: 36_200 },
	{ label: "South valley", from: 41_300, to: 58_400 },
	{ label: "Upland", from: 38_700, to: 41_900 },
	{ label: "Capital", from: 36_500, to: 63_700 },
	{ label: "Forest belt", from: 34_100, to: 33_800 },
	{ label: "Canal quarter", from: 31_900, to: 35_400 },
	{ label: "Far north", from: 29_400, to: null },
	{ label: "Sandbanks", from: 27_200, to: 30_100 },
	{ label: "Hill towns", from: 24_800, to: 26_300 },
	{ label: "Marshes", from: 22_100, to: 19_700 },
	{ label: "New quay", from: null, to: 28_600 },
	{ label: "Border", from: 18_300, to: 21_500 },
	{ label: "Outer bank", from: 15_600, to: 14_900 },
];

/** Features by weekly users: two that end level, the rest of the product as Other. */
const FEATURES: readonly DumbbellRow<Value>[] = [
	{ label: "Search", from: 9120, to: 9480 },
	{ label: "Dashboards", from: 8410, to: 11_260 },
	{ label: "Exports", from: 7730, to: 6120 },
	{ label: "Alerts", from: 6050, to: 7340 },
	{ label: "Comments", from: 5480, to: 5510 },
	{ label: "Scheduled reports", from: 4120, to: 7340 },
	{ label: "Imports", from: 3960, to: 2870 },
	{ label: "Sharing links", from: 2210, to: 4630 },
	{ label: "Audit log", from: 1890, to: 1920 },
	{ label: "Everything else", from: 3300, to: 3900, other: true },
];

const regions = {
	subtitle: "Regions by revenue, last quarter and this",
	measure: revenue,
	fromLabel: "Last quarter",
	toLabel: "This quarter",
};

export const slopeCards: Section["cards"] = [
	{
		title: "The order then, the order now",
		note: "Two lists, each in its own order, and one straight line a region between its two places. A line that changed place is in the chart's colour and one that kept its place is grey. Nothing is green or red, though the measure says up is better: the North coast fell seven places, and Old harbour lost one with its revenue unchanged. After each value now come the places moved and, in grey, the value's own change. Far north has no value this quarter and New quay had none last: each has a hollow dot on its one side, and the words say which column it is not in, never that it is new or gone.",
		span: 8,
		height: 520,
		draw: (env) =>
			slopeChart(REGIONS, { ...regions, title: "The capital took first place this quarter" }, env),
	},
	{
		title: "In a narrow tile",
		note: "The same regions in a third of the width, with room for half of them. The value's change and the values have given way so the lines keep their room. Each side keeps its own top places and counts the rest where it was cut; a region kept for its place on the other side stands under that line, with the place it holds.",
		span: 4,
		height: 300,
		draw: (env) => slopeChart(REGIONS, { ...regions, title: "The capital took first place" }, env),
	},
	{
		title: "Equal values share a place, and Other holds none",
		note: "Alerts and Scheduled reports end on the same number, so both are third and the next is fifth. Everything else is what was left over: it is never ranked, sits last on both sides with no place, and its line is grey.",
		span: 7,
		height: 340,
		draw: (env) =>
			slopeChart(
				FEATURES,
				{
					title: "Dashboards overtook search after the redesign",
					subtitle: "Features by weekly users, before and after",
					measure: users,
					fromLabel: "Before",
					toLabel: "After",
					slot: 3,
				},
				env,
			),
	},
	{
		title: "Two rows in focus",
		note: "The capital and the North coast are kept in colour and every other line is grey context. The places and the names stay in ink, so the rest can still be read.",
		span: 5,
		height: 340,
		draw: (env) =>
			slopeChart(
				REGIONS.slice(0, 12),
				{
					...regions,
					title: "The capital rose as the north coast fell",
					focus: ["Capital", "North coast"],
				},
				env,
			),
	},
];

/** Slope charts and interval charts: rows of two values each, read as a change and as a range. */
export const slopes: Section = {
	title: "Slopes and intervals",
	lead: "Rows of two values. A slope chart joins each thing's place then to its place now, so who rose and who fell is read from the lines' tilt. An interval chart draws each thing's low to high against one line, and says which clear it and which are not settled.",
	cards: [...slopeCards, ...intervalCards],
};
