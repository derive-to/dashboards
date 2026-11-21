import { defineDashboard, shareOf } from "derive-dashboards/core";
import { acmeModel } from "../model.ts";
import { HOURS, LAST_30_DAYS, PERIOD, pickList } from "./controls.ts";

const OPENED = { dimension: "task.createdAt", range: LAST_30_DAYS } as const;

/**
 * Projects and people as tables, for the lead who wants every number on one line: bars show
 * where the open work and the hours are, shading shows where work is slow or done. Every task
 * filter is here too, more than fit on one line: the first four stay on the bar, the rest wait
 * in the Filter menu until set. Each line counts new tasks, those opened in the period, as the
 * other dashboards do, so "still open" is the same number here as there.
 */
export const PROJECTS = {
	key: "projects",
	document: defineDashboard(acmeModel, {
		meta: {
			title: "Projects and people",
			description: "Every project and person on one line each, for the tasks opened in the period.",
		},
		tabs: [
			{
				id: "main",
				title: "Projects and people",
				layout: [
					{ widget: "projects", x: 0, y: 0, w: 12, h: 5 },
					{ widget: "people", x: 0, y: 5, w: 12, h: 7 },
				],
			},
		],
		widgets: {
			projects: {
				kind: "table",
				title: "Projects: new tasks open, done, pace",
				queries: {
					main: {
						kind: "aggregate",
						source: "task",
						dimensions: [
							{ id: "project", member: "task.project.name" },
							{ id: "team", member: "task.project.team" },
						],
						measures: [
							{ id: "open", measure: "task.open", label: "Still open" },
							{ id: "rate", measure: "task.doneRate" },
							{ id: "cycle", measure: "task.cycleP90" },
							{ id: "hours", measure: "task.hours" },
						],
						calc: [
							{ id: "share", formula: shareOf("open"), format: "percent", label: "Share of open" },
						],
						time: OPENED,
						order: [{ id: "o", by: "open", dir: "desc" }],
						total: true,
					},
				},
				display: { bars: ["open"], heat: ["rate", "cycle"] },
			},
			people: {
				kind: "table",
				title: "People: new tasks open, done, hours",
				queries: {
					main: {
						kind: "aggregate",
						source: "task",
						dimensions: [
							{ id: "who", member: "task.assignee.name" },
							{ id: "team", member: "task.assignee.team" },
						],
						measures: [
							{ id: "open", measure: "task.open", label: "Still open" },
							{ id: "done", measure: "task.done" },
							{ id: "hours", measure: "task.hours" },
							{ id: "avg", measure: "task.avgHours" },
						],
						time: OPENED,
						order: [{ id: "o", by: "hours", dir: "desc" }],
						total: true,
					},
				},
				display: { bars: ["hours"], heat: ["open"], compact: true },
			},
		},
		controls: [
			PERIOD,
			pickList("status", "Status", "task.status"),
			pickList("priority", "Priority", "task.priority"),
			pickList("assignee", "Assignee", "task.assignee.name", { none: true }),
			pickList("project", "Project", "task.project.name"),
			pickList("projectTeam", "Project team", "task.project.team"),
			pickList("assigneeTeam", "Assignee team", "task.assignee.team", { none: true }),
			HOURS,
		],
	}),
};
