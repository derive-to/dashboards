import { defineDashboard } from "derive-dashboards/core";
import { acmeModel } from "../model.ts";
import { LAST_12_WEEKS, LAST_30_DAYS, TASK_CONTROLS } from "./controls.ts";

const OPENED = { dimension: "task.createdAt", range: LAST_30_DAYS } as const;
const OPENED_WEEKLY = { dimension: "task.createdAt", grain: "week", range: LAST_12_WEEKS } as const;

/**
 * Workload, for a lead balancing the team: who has what open, who is taking on the most, and the
 * hours behind it. Every tile counts new tasks, those opened in the period, as Overview does.
 */
export const WORKLOAD = {
	key: "workload",
	document: defineDashboard(acmeModel, {
		meta: {
			title: "Workload",
			description:
				"Of the tasks opened in the period: who has them open, week by week, and their hours.",
		},
		tabs: [
			{
				id: "main",
				title: "Workload",
				layout: [
					{ widget: "open", x: 0, y: 0, w: 3, h: 2 },
					{ widget: "unassigned", x: 3, y: 0, w: 3, h: 2 },
					{ widget: "hours", x: 6, y: 0, w: 3, h: 2 },
					{ widget: "avgHours", x: 9, y: 0, w: 3, h: 2 },
					{ widget: "heatmap", x: 0, y: 2, w: 12, h: 6 },
					{ widget: "openByPerson", x: 0, y: 8, w: 6, h: 6 },
					{ widget: "hoursByTeam", x: 6, y: 8, w: 6, h: 6 },
				],
			},
		],
		widgets: {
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
			unassigned: {
				kind: "number",
				title: "New tasks open, unassigned",
				queries: {
					main: {
						kind: "aggregate",
						source: "task",
						measures: [
							{
								id: "n",
								measure: "task.open",
								label: "Unassigned",
								filter: { id: "f", member: "task.assignee.name", op: "notSet", values: [] },
							},
						],
						time: OPENED,
					},
				},
			},
			hours: {
				kind: "number",
				title: "Hours on new tasks",
				queries: {
					main: {
						kind: "aggregate",
						source: "task",
						measures: [{ id: "h", measure: "task.hours" }],
						time: { ...OPENED, compare: "previous_period" },
					},
				},
			},
			avgHours: {
				kind: "number",
				title: "Hours per new task",
				queries: {
					main: {
						kind: "aggregate",
						source: "task",
						measures: [{ id: "a", measure: "task.avgHours" }],
						time: { ...OPENED, compare: "previous_period" },
					},
				},
			},
			heatmap: {
				kind: "heatmap",
				title: "New tasks per person, weekly",
				queries: {
					main: {
						kind: "aggregate",
						source: "task",
						measures: [{ id: "n", measure: "task.count" }],
						dimensions: [{ id: "who", member: "task.assignee.name" }],
						time: OPENED_WEEKLY,
						fill: "zero",
					},
				},
			},
			openByPerson: {
				kind: "bar",
				title: "New tasks still open, per person",
				queries: {
					main: {
						kind: "aggregate",
						source: "task",
						measures: [{ id: "open", measure: "task.open" }],
						dimensions: [{ id: "who", member: "task.assignee.name" }],
						time: OPENED,
					},
				},
			},
			hoursByTeam: {
				kind: "area",
				title: "Hours on new tasks by team, weekly",
				queries: {
					main: {
						kind: "aggregate",
						source: "task",
						measures: [{ id: "h", measure: "task.hours" }],
						dimensions: [{ id: "team", member: "task.assignee.team" }],
						time: OPENED_WEEKLY,
						fill: "zero",
					},
				},
			},
		},
		controls: TASK_CONTROLS,
	}),
};
