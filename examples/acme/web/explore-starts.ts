import type { Widget } from "derive-dashboards/core";

const lastDays = (last: number) => ({ last, unit: "day", includeCurrent: true }) as const;

/** The questions Explore offers to start from, before one is asked: each shows Acme's data well. */
export const STARTS: readonly Widget[] = [
	{
		kind: "line",
		title: "Tasks by week",
		queries: {
			main: {
				kind: "aggregate",
				source: "task",
				measures: [{ id: "m1", measure: "task.count" }],
				time: { dimension: "task.createdAt", grain: "week", range: lastDays(90) },
			},
		},
	},
	{
		kind: "bar",
		title: "Hours logged by assignee name",
		queries: {
			main: {
				kind: "aggregate",
				source: "task",
				measures: [{ id: "m1", measure: "task.hours" }],
				dimensions: [{ id: "d1", member: "task.assignee.name" }],
				time: { dimension: "task.createdAt", range: lastDays(90) },
			},
		},
	},
	{
		kind: "number",
		title: "Done rate",
		queries: {
			main: {
				kind: "aggregate",
				source: "task",
				measures: [{ id: "m1", measure: "task.doneRate" }],
				time: { dimension: "task.createdAt", range: lastDays(30) },
			},
		},
	},
	{
		kind: "bar",
		title: "Tasks by status",
		queries: {
			main: {
				kind: "aggregate",
				source: "task",
				measures: [{ id: "m1", measure: "task.count" }],
				dimensions: [{ id: "d1", member: "task.status" }],
				time: { dimension: "task.createdAt", range: lastDays(90) },
			},
		},
	},
];
