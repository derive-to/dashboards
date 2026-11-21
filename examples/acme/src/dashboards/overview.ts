import { defineDashboard } from "derive-dashboards/core";
import { acmeModel } from "../model.ts";
import { LAST_6_MONTHS, LAST_12_WEEKS, LAST_30_DAYS, TASK_CONTROLS } from "./controls.ts";

const OPENED = { dimension: "task.createdAt", range: LAST_30_DAYS } as const;

/**
 * The page a lead or an exec opens first: is work coming in faster than it goes out, what is
 * still open, and what the workspace earns. "New tasks" are those opened in the period, by the
 * day they were opened; "closed" counts tasks by the day they closed, whenever they were opened. The same document for everyone; what each viewer
 * sees is up to the model (Grace sees her team's tasks and no revenue).
 */
export const OVERVIEW = {
	key: "overview",
	document: defineDashboard(acmeModel, {
		meta: {
			title: "Overview",
			description: "Tasks opened and closed, how many new ones are still open, and revenue.",
		},
		tabs: [
			{
				id: "main",
				title: "Overview",
				layout: [
					{ widget: "opened", x: 0, y: 0, w: 3, h: 2 },
					{ widget: "closed", x: 3, y: 0, w: 3, h: 2 },
					{ widget: "open", x: 6, y: 0, w: 3, h: 2 },
					{ widget: "revenue", x: 9, y: 0, w: 3, h: 2 },
					{ widget: "trend", x: 0, y: 2, w: 12, h: 4 },
					{ widget: "byStatus", x: 0, y: 6, w: 6, h: 4 },
					{ widget: "projects", x: 6, y: 6, w: 6, h: 4 },
					{ widget: "revenueByPlan", x: 0, y: 10, w: 12, h: 4 },
				],
			},
		],
		widgets: {
			// Each headline against the 30 days before: the tile shows both, and each drills.
			opened: {
				kind: "number",
				title: "Tasks opened",
				queries: {
					main: {
						kind: "aggregate",
						source: "task",
						measures: [{ id: "n", measure: "task.count" }],
						time: { ...OPENED, compare: "previous_period" },
					},
				},
			},
			closed: {
				kind: "number",
				title: "Tasks closed",
				queries: {
					main: {
						kind: "aggregate",
						source: "task",
						measures: [{ id: "n", measure: "task.done" }],
						time: { dimension: "task.closedAt", range: LAST_30_DAYS, compare: "previous_period" },
					},
				},
			},
			open: {
				kind: "number",
				title: "New tasks still open",
				queries: {
					main: {
						kind: "aggregate",
						source: "task",
						measures: [{ id: "open", measure: "task.open" }],
						time: OPENED,
					},
				},
			},
			revenue: {
				kind: "number",
				title: "Revenue invoiced",
				queries: {
					main: {
						kind: "aggregate",
						source: "invoice",
						measures: [{ id: "r", measure: "invoice.revenue" }],
						time: {
							dimension: "invoice.issuedOn",
							range: LAST_30_DAYS,
							compare: "previous_period",
						},
					},
				},
			},
			trend: {
				kind: "line",
				title: "New tasks each week, and how many are done",
				queries: {
					main: {
						kind: "aggregate",
						source: "task",
						measures: [
							{ id: "opened", measure: "task.count", label: "Opened" },
							{ id: "done", measure: "task.done", label: "Done" },
						],
						time: { dimension: "task.createdAt", grain: "week", range: LAST_12_WEEKS },
						fill: "zero",
					},
				},
			},
			byStatus: {
				kind: "bar",
				title: "New tasks by status now",
				queries: {
					main: {
						kind: "aggregate",
						source: "task",
						measures: [{ id: "n", measure: "task.count" }],
						dimensions: [{ id: "s", member: "task.status" }],
						time: OPENED,
					},
				},
			},
			projects: {
				kind: "list",
				title: "Projects with the most new tasks open",
				queries: {
					main: {
						kind: "aggregate",
						source: "task",
						measures: [{ id: "open", measure: "task.open" }],
						dimensions: [
							{ id: "project", member: "task.project.name" },
							{ id: "team", member: "task.project.team" },
						],
						time: OPENED,
						order: [{ id: "o", by: "open", dir: "desc" }],
						limit: 5,
					},
				},
				display: { title: "project", subtitle: ["team"], meta: "open", empty: "Nothing open." },
			},
			revenueByPlan: {
				kind: "bar",
				title: "Revenue by plan, monthly",
				queries: {
					main: {
						kind: "aggregate",
						source: "invoice",
						measures: [{ id: "r", measure: "invoice.revenue" }],
						dimensions: [{ id: "plan", member: "invoice.plan" }],
						time: { dimension: "invoice.issuedOn", grain: "month", range: LAST_6_MONTHS },
						fill: "zero",
					},
				},
			},
		},
		controls: TASK_CONTROLS,
	}),
};
