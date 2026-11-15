import type { CodeDashboard, Op } from "derive-dashboards/core";
import { lastDays, tasks } from "./dashboards.ts";

const LAST_90 = { dimension: "task.createdAt", range: lastDays(90) };
const LIST_OPS: Op[] = ["equals", "in", "notEquals", "notIn"];
const NONE_OPS: Op[] = [...LIST_OPS, "set", "notSet"];
/** A many-value filter whose values come from the data; `none` adds "None" (the field is empty). */
const pickList = (id: string, label: string, member: string, more: { none?: boolean } = {}) => ({
	id,
	label,
	kind: "filter" as const,
	member,
	ops: more.none === true ? NONE_OPS : LIST_OPS,
	values: "lookup" as const,
	multi: true,
});

/**
 * Triage: the same tasks behind many filters, to show the bar with more than fit on one line.
 * The first four stay on the bar; the rest wait in the Filter menu until set.
 */
export const TRIAGE: CodeDashboard = {
	key: "triage",
	document: {
		specVersion: 1,
		meta: { title: "Triage", description: "Every task filter at once." },
		tabs: [
			{
				id: "main",
				title: "Triage",
				layout: [
					{ widget: "open", x: 0, y: 0, w: 4, h: 2 },
					{ widget: "hours", x: 4, y: 0, w: 4, h: 2 },
					{ widget: "done", x: 8, y: 0, w: 4, h: 2 },
					{ widget: "byProject", x: 0, y: 2, w: 6, h: 5 },
					{ widget: "byTeam", x: 6, y: 2, w: 6, h: 5 },
				],
			},
		],
		widgets: {
			open: {
				kind: "number",
				title: "Open tasks",
				queries: {
					main: tasks({ measures: [{ id: "open", measure: "task.open" }], time: LAST_90 }),
				},
			},
			hours: {
				kind: "number",
				title: "Hours logged",
				queries: { main: tasks({ measures: [{ id: "h", measure: "task.hours" }], time: LAST_90 }) },
			},
			done: {
				kind: "number",
				title: "Done rate",
				queries: {
					main: tasks({ measures: [{ id: "r", measure: "task.doneRate" }], time: LAST_90 }),
				},
			},
			byProject: {
				kind: "table",
				title: "By project",
				queries: {
					main: tasks({
						measures: [
							{ id: "n", measure: "task.count" },
							{ id: "h", measure: "task.hours" },
						],
						dimensions: [{ id: "p", member: "task.project.name" }],
						time: LAST_90,
						order: [{ id: "o", by: "n", dir: "desc" }],
					}),
				},
			},
			byTeam: {
				kind: "bar",
				title: "By assignee team",
				queries: {
					main: tasks({
						measures: [{ id: "n", measure: "task.count" }],
						dimensions: [{ id: "t", member: "task.assignee.team" }],
						time: LAST_90,
					}),
				},
			},
		},
		controls: [
			{
				id: "range",
				label: "Created",
				kind: "date_range",
				presets: [lastDays(7), lastDays(30), lastDays(90)],
			},
			pickList("status", "Status", "task.status"),
			pickList("priority", "Priority", "task.priority"),
			pickList("assignee", "Assignee", "task.assignee.name", { none: true }),
			pickList("project", "Project", "task.project.name"),
			pickList("projectTeam", "Project team", "task.project.team"),
			pickList("assigneeTeam", "Assignee team", "task.assignee.team", { none: true }),
			{
				id: "hours",
				label: "Hours",
				kind: "filter",
				member: "task.hoursLogged",
				ops: ["between", "gte", "lt"],
				multi: true,
			},
		],
		scope: { bySource: {} },
	},
};
