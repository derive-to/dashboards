import { type IntervalRow, intervalChart, type Measure, measure, type Value } from "../src/index";
import type { Section } from "./page";

// Estimates with their intervals: the lift of each variant of a test against the line of no
// change, a forecast with a low and a high and no line to judge by, and a crowded tile with long
// names, a row with no interval, a row with no estimate and an interval too narrow to see. Every
// name and number here is invented.

const VARIANTS: readonly IntervalRow<Value>[] = [
	{ label: "Shorter form", value: 0.042, low: 0.011, high: 0.073 },
	{ label: "Annual plan first", value: 0.008, low: -0.024, high: 0.04 },
	{ label: "Social proof", value: 0.015, low: -0.01, high: 0.04 },
	{ label: "Longer trial", value: -0.03, low: -0.059, high: -0.002 },
	{ label: "New headline", value: 0.02, low: -0.005, high: 0.045 },
	{ label: "Live chat", value: 0.061, low: 0.034, high: 0.088 },
];

const FORECAST: readonly IntervalRow<Value>[] = [
	{ label: "North America", value: 412_000, low: 380_000, high: 450_000 },
	{ label: "Western Europe", value: 288_000, low: 251_000, high: 331_000 },
	{ label: "Asia Pacific", value: 243_000, low: 186_000, high: 312_000 },
	{ label: "Nordics", value: 201_000, low: 188_000, high: 214_000 },
	{ label: "Latin America", value: 174_000, low: 139_000, high: 219_000 },
];

const SEGMENTS: readonly IntervalRow<Value>[] = [
	{ label: "Enterprise accounts in North America", value: -2.4, low: -3.9, high: -0.9 },
	{ label: "Self-serve signups", value: 0.3, low: -0.1, high: 0.7 },
	{ label: "Education and nonprofit plans together", value: 1.8, low: 0.4, high: 3.2 },
	{ label: "Partners", value: -0.6, low: null, high: null },
	{ label: "Trial", value: 0.5, low: 0.45, high: 0.55 },
	{ label: "Resellers in Western Europe", value: null, low: null, high: null },
	{ label: "Team", value: -1.1, low: -6.5, high: 4.3 },
	{ label: "Starter", value: 0.9, low: 0.2, high: 1.6 },
	{ label: "Scale", value: -0.2, low: -0.9, high: 0.5 },
	{ label: "Agency", value: 2.2, low: 1.5, high: 2.9 },
	{ label: "Government", value: -3.1, low: -4.4, high: -1.8 },
	{ label: "Startups", value: 0.4, low: -0.4, high: 1.2 },
];

/** Hours, to a tenth, with a true minus: a change in a response time, better when it falls. */
const hours: Measure = {
	label: "Change in first response time",
	tick: (v) => `${v < 0 ? "−" : ""}${String(Math.abs(Math.round(v * 10) / 10))}h`,
	text: (v) => `${v < 0 ? "−" : ""}${Math.abs(v).toFixed(1)}h`,
	better: "down",
};

export const intervalCards: Section["cards"] = [
	{
		title: "Clear of the line, or not settled",
		note: "Each dot is an estimate, and the pale bar under it runs from the low to the high of its 95% interval. A row is in colour only when its whole bar is clear of the dashed line: green on the better side, red on the worse, and the words at the axis's ends say which side is which. A bar that crosses the line is grey, as strong as the others: it is not settled, which is not the same as no change.",
		span: 8,
		height: 320,
		draw: (env) =>
			intervalChart(
				VARIANTS,
				{
					title: "Two variants beat the control, one loses to it",
					subtitle: "Lift in conversion against the control, with 95% intervals",
					measure: measure("Lift in conversion", { percent: true, better: "up" }),
					intervalLabel: "95% interval",
					reference: { value: 0, label: "No change" },
				},
				env,
			),
	},
	{
		title: "A low and a high, and no line",
		note: "With no line to judge by, every row is the chart's own colour and nothing is called better or worse. The axis runs from the lowest low to the highest high and is not held to zero: these are places on a scale, not lengths. In this width the estimates are written and the intervals are left to the pointer, for every row alike.",
		span: 4,
		height: 320,
		draw: (env) =>
			intervalChart(
				FORECAST,
				{
					title: "Asia Pacific is the least sure",
					subtitle: "Forecast revenue next quarter, low to high",
					measure: measure("Forecast revenue", { currency: "USD" }),
					intervalLabel: "80% forecast interval",
					sort: "value",
				},
				env,
			),
	},
	{
		title: "A crowded tile",
		note: "Lower is better here, so better is at the left. Long names are cut, and the rows that do not fit are named under the axis. Partners has an estimate and no interval: its dot stands alone, grey, and is not judged. Resellers has no estimate and draws nothing. Trial's interval is narrower than its dot, and clear of the line all the same.",
		span: 5,
		height: 320,
		draw: (env) =>
			intervalChart(
				SEGMENTS,
				{
					title: "Response time by segment",
					subtitle: "Change against last quarter, with 90% intervals",
					measure: hours,
					intervalLabel: "90% interval",
					reference: { value: 0, label: "Last quarter" },
				},
				env,
			),
	},
];
