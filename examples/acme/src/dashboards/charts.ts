import { defineDashboard } from "derive-dashboards/core";
import { acmeModel } from "../model.ts";
import { LAST_12_WEEKS, LAST_30_DAYS, TASK_CONTROLS } from "./controls.ts";

const CLOSED = { dimension: "task.closedAt", range: LAST_30_DAYS } as const;
const CLOSED_WEEKLY = { dimension: "task.closedAt", grain: "week", range: LAST_12_WEEKS } as const;
const OPENED_WEEKLY = { dimension: "task.createdAt", grain: "week", range: LAST_12_WEEKS } as const;
const LAST_90_DAYS = { last: 90, unit: "day" } as const;
const OPEN = { id: "open", member: "task.status", op: "notEquals", values: ["done"] } as const;
const ASSIGNED = { id: "assigned", member: "task.assignee.name", op: "set", values: [] } as const;

/**
 * Charts, a tour of the chart kinds on Acme's own tasks: what open work is made of, where it
 * moved, how long work takes and how far it spreads, and each figure read against a goal or a
 * level. Every tile asks a question a lead would ask of this data. A goal or a level is an entry
 * of the tile's query: a calc of a constant (`{ lit: 500 }`) or of the total (`of: "total"`).
 */
export const CHARTS = {
	key: "charts",
	document: defineDashboard(acmeModel, {
		meta: {
			title: "Charts",
			description:
				"What open work is made of and where it went, how long work takes and how it spreads, and figures read against goals.",
		},
		tabs: [
			{
				id: "moves",
				title: "Where work goes",
				layout: [
					{ widget: "openNow", x: 0, y: 0, w: 4, h: 2 },
					{ widget: "closedGoal", x: 4, y: 0, w: 4, h: 2 },
					{ widget: "openParts", x: 0, y: 2, w: 8, h: 2 },
					{ widget: "calendar", x: 8, y: 0, w: 4, h: 4 },
					{ widget: "loom", x: 0, y: 4, w: 6, h: 6 },
					{ widget: "chord", x: 6, y: 4, w: 6, h: 6 },
					{ widget: "slope", x: 0, y: 10, w: 6, h: 5 },
					{ widget: "change", x: 6, y: 10, w: 6, h: 5 },
				],
			},
			{
				id: "spread",
				title: "How long, how spread",
				layout: [
					{ widget: "density", x: 0, y: 0, w: 6, h: 5 },
					{ widget: "openWork", x: 6, y: 0, w: 6, h: 5 },
					{ widget: "estimates", x: 0, y: 5, w: 12, h: 6 },
					{ widget: "people", x: 0, y: 11, w: 12, h: 6 },
				],
			},
			{
				id: "goals",
				title: "Against a goal",
				layout: [
					{ widget: "teamGoal", x: 0, y: 0, w: 6, h: 4 },
					{ widget: "personAround", x: 6, y: 0, w: 6, h: 5 },
					{ widget: "closedAround", x: 0, y: 5, w: 6, h: 4 },
					{ widget: "openedBefore", x: 6, y: 5, w: 6, h: 4 },
					{ widget: "projectHours", x: 0, y: 9, w: 6, h: 4 },
					{ widget: "hoursShaded", x: 6, y: 9, w: 6, h: 4 },
					{ widget: "teamColumns", x: 0, y: 13, w: 12, h: 4 },
				],
			},
		],
		widgets: {
			openNow: {
				kind: "number",
				title: "Open tasks",
				queries: {
					main: {
						kind: "aggregate",
						source: "task",
						measures: [{ id: "n", measure: "task.open" }],
					},
				},
			},
			// A goal is a calc of a constant: the number fills a ring toward it.
			closedGoal: {
				kind: "number",
				title: "Tasks closed, last 30 days",
				queries: {
					main: {
						kind: "aggregate",
						source: "task",
						measures: [{ id: "n", measure: "task.done" }],
						calc: [{ id: "goal", formula: { lit: 500 }, label: "Goal" }],
						time: CLOSED,
					},
				},
				display: { target: "goal" },
			},
			// The open tasks by where they stand, named under the bar so the number above stays clear.
			openParts: {
				kind: "parts",
				title: "Where open tasks stand",
				queries: {
					main: {
						kind: "aggregate",
						source: "task",
						measures: [{ id: "n", measure: "task.open" }],
						dimensions: [{ id: "status", member: "task.status" }],
						filters: OPEN,
					},
				},
				display: { namesUnder: true },
			},
			// A count by day needs fill: "zero", or a day with nothing closed reads as a day with no value.
			calendar: {
				kind: "calendar",
				title: "Tasks closed each day",
				queries: {
					main: {
						kind: "aggregate",
						source: "task",
						measures: [{ id: "n", measure: "task.done" }],
						time: { dimension: "task.closedAt", grain: "day", range: LAST_90_DAYS },
						fill: "zero",
					},
				},
			},
			// From each status a week ago to the status now: where last week's open work went.
			loom: {
				kind: "loom",
				title: "Where last week's open tasks went",
				queries: {
					main: {
						kind: "aggregate",
						source: "task",
						measures: [{ id: "n", measure: "task.count" }],
						dimensions: [
							{ id: "before", member: "task.statusWeekAgo" },
							{ id: "now", member: "task.status" },
						],
						filters: {
							id: "wasOpen",
							member: "task.statusWeekAgo",
							op: "in",
							values: ["todo", "doing", "review"],
						},
					},
				},
				display: { fromLabel: "A week ago", toLabel: "Now" },
			},
			// The person's team to the project's team: the hours each team spends on another's work.
			chord: {
				kind: "chord",
				title: "Hours spent on another team's projects",
				queries: {
					main: {
						kind: "aggregate",
						source: "task",
						measures: [{ id: "h", measure: "task.hours" }],
						dimensions: [
							{ id: "from", member: "task.assignee.team" },
							{ id: "to", member: "task.project.team" },
						],
						filters: { id: "hasTeam", member: "task.assignee.team", op: "set", values: [] },
					},
				},
			},
			// Each person's place by tasks closed, these 30 days and the 30 before.
			slope: {
				kind: "slope",
				title: "Who closed the most, against the 30 days before",
				queries: {
					main: {
						kind: "aggregate",
						source: "task",
						measures: [{ id: "n", measure: "task.done" }],
						dimensions: [{ id: "who", member: "task.assignee.name" }],
						filters: ASSIGNED,
						time: { ...CLOSED, compare: "previous_period" },
					},
				},
			},
			// A change that runs both ways: its bars stand on a centre line, left in the warning colour.
			change: {
				kind: "table",
				title: "Who closed more than the 30 days before",
				queries: {
					main: {
						kind: "aggregate",
						source: "task",
						measures: [{ id: "n", measure: "task.done" }],
						dimensions: [{ id: "who", member: "task.assignee.name" }],
						calc: [
							{
								id: "change",
								formula: { op: "-", args: [{ ref: "n" }, { ref: "n", of: "previous" }] },
								label: "Change",
								better: "higher",
							},
						],
						filters: ASSIGNED,
						time: { ...CLOSED, compare: "previous_period" },
						order: [{ id: "o", by: "change", dir: "desc" }],
					},
				},
				display: { bars: ["change"] },
			},
			// A row a task: its time to close, spread over each team's tasks.
			density: {
				kind: "density",
				title: "How long tasks take to close, by team",
				queries: {
					main: {
						kind: "aggregate",
						source: "task",
						measures: [{ id: "days", measure: "task.cycleP50", label: "Time to close" }],
						dimensions: [
							{ id: "task", member: "task.id" },
							{ id: "team", member: "task.project.team" },
						],
						time: { dimension: "task.closedAt", range: LAST_90_DAYS },
					},
				},
			},
			// The likely hours of each project's open work, between its best and worst case.
			openWork: {
				kind: "interval",
				title: "Hours of open work, by project",
				queries: {
					main: {
						kind: "aggregate",
						source: "task",
						measures: [
							{ id: "likely", measure: "task.estimate" },
							{ id: "low", measure: "task.estimateLow" },
							{ id: "high", measure: "task.estimateHigh" },
						],
						calc: [{ id: "capacity", formula: { lit: 200 }, label: "A month's capacity" }],
						dimensions: [{ id: "project", member: "task.project.name" }],
						filters: OPEN,
					},
				},
				display: {
					low: "low",
					high: "high",
					reference: "capacity",
					intervalLabel: "Best to worst case",
				},
			},
			// A row a task: what it was estimated at, and what it took, a fit through each priority.
			estimates: {
				kind: "scatter",
				title: "Hours estimated against hours logged, last 30 days",
				queries: {
					main: {
						kind: "aggregate",
						source: "task",
						measures: [
							{ id: "estimate", measure: "task.estimate" },
							{ id: "logged", measure: "task.hours" },
						],
						dimensions: [
							{ id: "task", member: "task.id" },
							{ id: "priority", member: "task.priority" },
						],
						time: CLOSED,
					},
				},
				display: { fit: "line", panels: true },
			},
			// A person a dot, drawn as their picture: how much each closes, and how long their tasks
			// are. A goal and everyone's hours per task part the plot in four.
			people: {
				kind: "scatter",
				title: "Tasks closed against hours per task, by person",
				queries: {
					main: {
						kind: "aggregate",
						source: "task",
						measures: [
							{ id: "n", measure: "task.done" },
							{ id: "hours", measure: "task.avgHours" },
						],
						calc: [
							{ id: "goal", formula: { lit: 40 }, label: "Goal" },
							{ id: "allHours", formula: { ref: "hours", of: "total" }, label: "Everyone" },
						],
						dimensions: [
							{ id: "who", member: "task.assignee.name" },
							{ id: "face", member: "task.assignee.avatar" },
						],
						filters: ASSIGNED,
						time: CLOSED,
					},
				},
				display: {
					image: "face",
					across: "goal",
					up: "allHours",
					corners: [
						"Few tasks, long ones",
						"Many tasks, long ones",
						"Few tasks, short ones",
						"Many tasks, short ones",
					],
				},
			},
			// Each team's tasks closed against the goal each team is set.
			teamGoal: {
				kind: "bar",
				title: "Tasks closed by team, against the goal",
				queries: {
					main: {
						kind: "aggregate",
						source: "task",
						measures: [{ id: "n", measure: "task.done" }],
						// A query with calcs draws its calcs, so the bars are a calc too.
						calc: [
							{ id: "closed", formula: { ref: "n" }, label: "Closed", better: "higher" },
							{ id: "goal", formula: { lit: 150 }, label: "Goal" },
						],
						dimensions: [{ id: "team", member: "task.project.team" }],
						time: CLOSED,
					},
				},
				display: { against: "goal", goal: true },
			},
			// Each person's share of their tasks done, against everyone's: bars start at everyone's.
			personAround: {
				kind: "bar",
				title: "Share of tasks done by person, against everyone's",
				queries: {
					main: {
						kind: "aggregate",
						source: "task",
						measures: [
							{ id: "done", measure: "task.done" },
							{ id: "all", measure: "task.count" },
						],
						calc: [
							{
								id: "rate",
								formula: {
									op: "*",
									args: [{ op: "/", args: [{ ref: "done" }, { ref: "all" }] }, { lit: 100 }],
								},
								format: "percent",
								label: "Done",
								better: "higher",
							},
							{
								id: "everyone",
								formula: { ref: "rate", of: "total" },
								format: "percent",
								label: "Everyone",
							},
						],
						dimensions: [{ id: "who", member: "task.assignee.name" }],
						filters: ASSIGNED,
					},
				},
				display: { around: "everyone" },
			},
			// Each week's closed tasks read around the weekly goal: above it good, below it bad.
			closedAround: {
				kind: "line",
				title: "Tasks closed each week, around the goal",
				queries: {
					main: {
						kind: "aggregate",
						source: "task",
						measures: [{ id: "n", measure: "task.done", label: "Closed" }],
						calc: [{ id: "goal", formula: { lit: 110 }, label: "Weekly goal" }],
						time: CLOSED_WEEKLY,
						fill: "zero",
					},
				},
				display: { around: "goal" },
			},
			// Each week's new tasks against the same week of the six before, the gap filled.
			openedBefore: {
				kind: "line",
				title: "Tasks opened each week, against the 6 weeks before",
				queries: {
					main: {
						kind: "aggregate",
						source: "task",
						measures: [{ id: "n", measure: "task.count", label: "Opened" }],
						time: {
							...OPENED_WEEKLY,
							range: { last: 6, unit: "week" },
							compare: "previous_period",
						},
						fill: "zero",
					},
				},
				display: { between: ["n"] },
			},
			// Long project names, written inside their bars, the rows packed close.
			projectHours: {
				kind: "bar",
				title: "Hours logged by project, last 30 days",
				queries: {
					main: {
						kind: "aggregate",
						source: "task",
						measures: [{ id: "h", measure: "task.hours" }],
						dimensions: [{ id: "project", member: "task.project.name" }],
						time: { dimension: "task.createdAt", range: LAST_30_DAYS },
					},
				},
				display: { namesInside: true },
			},
			// One series over time, each column as strong as it is large.
			hoursShaded: {
				kind: "bar",
				title: "Hours logged each week",
				queries: {
					main: {
						kind: "aggregate",
						source: "task",
						measures: [{ id: "h", measure: "task.hours" }],
						time: OPENED_WEEKLY,
						fill: "zero",
					},
				},
				display: { shade: true },
			},
			teamColumns: {
				kind: "multiples",
				title: "Tasks opened each week, per team",
				queries: {
					main: {
						kind: "aggregate",
						source: "task",
						measures: [{ id: "n", measure: "task.count" }],
						dimensions: [{ id: "team", member: "task.project.team" }],
						time: OPENED_WEEKLY,
						fill: "zero",
					},
				},
				display: { columns: true },
			},
		},
		controls: TASK_CONTROLS,
	}),
};
