import type { WireQuery } from "@derive-to/dashboards-core";

const last = (n: number, unit: "day" | "week" | "month") => ({
	last: n,
	unit,
	includeCurrent: true,
});

/** One dashboard's tiles, as the queries a host would store. */
export const DASHBOARD: readonly { title: string; query: WireQuery }[] = [
	{
		title: "Open tasks and hours, last 30 days",
		query: {
			kind: "aggregate",
			source: "task",
			measures: [
				{ id: "m1", measure: "task.open" },
				{ id: "m2", measure: "task.hours" },
				{ id: "m3", measure: "task.avgHours" },
			],
			time: { dimension: "task.createdAt", range: last(30, "day") },
		},
	},
	{
		title: "Tasks by status and priority, top 5, with Other and a total",
		query: {
			kind: "aggregate",
			source: "task",
			measures: [{ id: "m1", measure: "task.count" }],
			dimensions: [
				{ id: "d1", member: "task.status" },
				{ id: "d2", member: "task.priority" },
			],
			limit: 5,
			other: true,
			total: true,
		},
	},
	{
		title: "Tasks created per week, last 6 weeks",
		query: {
			kind: "aggregate",
			source: "task",
			measures: [{ id: "m1", measure: "task.count" }],
			time: { dimension: "task.createdAt", grain: "week", range: last(6, "week") },
			fill: "zero",
		},
	},
	{
		title: "Hours by assignee, top 3, and cycle time",
		query: {
			kind: "aggregate",
			source: "task",
			measures: [
				{ id: "m1", measure: "task.hours" },
				{ id: "m2", measure: "task.cycleP90" },
			],
			dimensions: [{ id: "d1", member: "task.assignee.name" }],
			filters: { member: "task.status", op: "equals", values: ["done"] },
			limit: 3,
		},
	},
	{
		title: "Revenue by month, last 6 months (admins only)",
		query: {
			kind: "aggregate",
			source: "invoice",
			measures: [{ id: "m1", measure: "invoice.revenue" }],
			time: { dimension: "invoice.issuedOn", grain: "month", range: last(6, "month") },
			fill: "zero",
		},
	},
];
