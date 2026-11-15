import { type CodeDashboard, type Op, type StoredQuery, shareOf } from "derive-dashboards/core";

const lastDays = (n: number) => ({ last: n, unit: "day" as const, includeCurrent: true });
const tasks = (more: Omit<StoredQuery, "kind" | "source">): StoredQuery => ({
	kind: "aggregate",
	source: "task",
	...more,
});

/** Acme's overview: the same document for everyone; what each viewer sees is up to the model. */
export const OVERVIEW: CodeDashboard = {
	key: "overview",
	document: {
		specVersion: 1,
		meta: {
			title: "Team overview",
			description: "Tasks, hours and revenue across your workspace.",
		},
		tabs: [
			{
				id: "main",
				title: "Overview",
				layout: [
					{ widget: "open", x: 0, y: 0, w: 3, h: 2 },
					{ widget: "hours", x: 3, y: 0, w: 3, h: 2 },
					{ widget: "avgHours", x: 6, y: 0, w: 3, h: 2 },
					{ widget: "cycle", x: 9, y: 0, w: 3, h: 2 },
					{ widget: "created", x: 0, y: 2, w: 8, h: 4 },
					{ widget: "byStatus", x: 8, y: 2, w: 4, h: 4 },
					{ widget: "byAssignee", x: 0, y: 6, w: 6, h: 5 },
					{ widget: "revenue", x: 6, y: 6, w: 6, h: 5 },
					{ widget: "workload", x: 0, y: 11, w: 6, h: 5 },
					{ widget: "statusShare", x: 6, y: 11, w: 6, h: 5 },
					{ widget: "doneRate", x: 0, y: 16, w: 3, h: 2 },
				],
			},
		],
		widgets: {
			open: {
				kind: "number",
				title: "Open tasks",
				queries: {
					main: tasks({
						measures: [{ id: "open", measure: "task.open" }],
						// Against the 30 days before: the tile shows both, and each drills.
						time: {
							dimension: "task.createdAt",
							range: lastDays(30),
							compare: "previous_period",
						},
					}),
				},
			},
			doneRate: {
				kind: "number",
				title: "Done rate",
				queries: {
					main: tasks({
						measures: [{ id: "r", measure: "task.doneRate" }],
						time: { dimension: "task.createdAt", range: lastDays(30) },
					}),
				},
			},
			hours: {
				kind: "number",
				title: "Hours logged",
				queries: {
					main: tasks({
						measures: [{ id: "h", measure: "task.hours" }],
						time: { dimension: "task.createdAt", range: lastDays(30) },
					}),
				},
			},
			avgHours: {
				kind: "number",
				title: "Hours per task",
				queries: {
					main: tasks({
						measures: [{ id: "a", measure: "task.avgHours" }],
						time: { dimension: "task.createdAt", range: lastDays(30) },
					}),
				},
			},
			cycle: {
				kind: "number",
				title: "Tasks closed",
				queries: {
					main: tasks({
						measures: [
							{
								id: "n",
								measure: "task.count",
								filter: { id: "f", member: "task.status", op: "equals", values: ["done"] },
							},
						],
						time: { dimension: "task.createdAt", range: lastDays(30) },
					}),
				},
			},
			created: {
				kind: "line",
				title: "Tasks created per week",
				queries: {
					main: tasks({
						measures: [{ id: "n", measure: "task.count" }],
						time: {
							dimension: "task.createdAt",
							grain: "week",
							range: { last: 12, unit: "week", includeCurrent: true },
						},
						fill: "zero",
					}),
				},
			},
			byStatus: {
				kind: "bar",
				title: "Tasks by status",
				queries: {
					main: tasks({
						measures: [{ id: "n", measure: "task.count" }],
						dimensions: [{ id: "s", member: "task.status" }],
						time: { dimension: "task.createdAt", range: lastDays(30) },
					}),
				},
			},
			byAssignee: {
				kind: "table",
				title: "Hours by assignee",
				queries: {
					main: tasks({
						measures: [
							{ id: "h", measure: "task.hours" },
							{ id: "n", measure: "task.count" },
						],
						dimensions: [{ id: "who", member: "task.assignee.name" }],
						time: { dimension: "task.createdAt", range: lastDays(30) },
						order: [{ id: "o", by: "h", dir: "desc" }],
						limit: 5,
						other: true,
						total: true,
					}),
				},
			},
			// The top 5 assignees, each bar split into the top 2 priorities and Other.
			workload: {
				kind: "bar",
				title: "Tasks by assignee and priority",
				queries: {
					main: tasks({
						measures: [{ id: "n", measure: "task.count" }],
						dimensions: [
							{ id: "who", member: "task.assignee.name", limit: 5 },
							{ id: "p", member: "task.priority", limit: 2, other: true },
						],
						time: { dimension: "task.createdAt", range: lastDays(30) },
					}),
				},
			},
			statusShare: {
				kind: "table",
				title: "Share of tasks by status",
				queries: {
					main: tasks({
						measures: [{ id: "n", measure: "task.count" }],
						dimensions: [{ id: "s", member: "task.status" }],
						time: { dimension: "task.createdAt", range: lastDays(30) },
						calc: [{ id: "share", formula: shareOf("n"), format: "percent", label: "Share" }],
					}),
				},
			},
			revenue: {
				kind: "bar",
				title: "Revenue by month",
				queries: {
					main: {
						kind: "aggregate",
						source: "invoice",
						measures: [{ id: "r", measure: "invoice.revenue" }],
						time: {
							dimension: "invoice.issuedOn",
							grain: "month",
							range: { last: 6, unit: "month", includeCurrent: true },
						},
						fill: "zero",
					},
				},
			},
		},
		controls: [
			{
				id: "range",
				label: "Created",
				kind: "date_range",
				presets: [
					lastDays(7),
					lastDays(30),
					lastDays(90),
					{ last: 1, unit: "month", includeCurrent: true },
					{ last: 1, unit: "quarter", includeCurrent: true },
					{ last: 1, unit: "year", includeCurrent: true },
				],
			},
			{
				id: "priority",
				label: "Priority",
				kind: "filter",
				member: "task.priority",
				ops: ["equals", "in", "notEquals", "notIn"],
				values: ["low", "medium", "high", "urgent"],
				multi: true,
			},
			{
				id: "status",
				label: "Status",
				kind: "filter",
				member: "task.status",
				ops: ["equals", "in", "notEquals", "notIn"],
				values: "lookup",
				multi: true,
			},
			{
				id: "assignee",
				label: "Assignee",
				kind: "filter",
				member: "task.assignee.name",
				ops: ["equals", "in", "notEquals", "notIn", "set", "notSet"],
				values: "lookup",
				multi: true,
			},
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
