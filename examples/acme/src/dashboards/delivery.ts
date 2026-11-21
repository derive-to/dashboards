import { defineDashboard } from "derive-dashboards/core";
import { acmeModel } from "../model.ts";
import { LAST_12_WEEKS, LAST_30_DAYS, TASK_CONTROLS } from "./controls.ts";

const CLOSED = { dimension: "task.closedAt", range: LAST_30_DAYS } as const;
const CLOSED_WEEKLY = { dimension: "task.closedAt", grain: "week", range: LAST_12_WEEKS } as const;

/** Delivery, for a project lead: how much gets done each week, how long it takes, and where work stalls. */
export const DELIVERY = {
	key: "delivery",
	document: defineDashboard(acmeModel, {
		meta: {
			title: "Delivery",
			description:
				"Throughput and time to close by the day tasks closed, and how far new tasks got.",
		},
		tabs: [
			{
				id: "main",
				title: "Delivery",
				layout: [
					{ widget: "closed", x: 0, y: 0, w: 3, h: 2 },
					{ widget: "cycleMedian", x: 3, y: 0, w: 3, h: 2 },
					{ widget: "cycleSlow", x: 6, y: 0, w: 3, h: 2 },
					{ widget: "doneRate", x: 9, y: 0, w: 3, h: 2 },
					{ widget: "throughput", x: 0, y: 2, w: 12, h: 4 },
					{ widget: "cycleTrend", x: 0, y: 6, w: 6, h: 4 },
					{ widget: "cycleByPriority", x: 6, y: 6, w: 6, h: 4 },
					{ widget: "funnel", x: 0, y: 10, w: 6, h: 6 },
					{ widget: "byTeam", x: 6, y: 10, w: 6, h: 6 },
				],
			},
		],
		widgets: {
			closed: {
				kind: "number",
				title: "Tasks closed",
				queries: {
					main: {
						kind: "aggregate",
						source: "task",
						measures: [{ id: "n", measure: "task.done" }],
						time: { ...CLOSED, compare: "previous_period" },
					},
				},
			},
			cycleMedian: {
				kind: "number",
				title: "Median time to close",
				queries: {
					main: {
						kind: "aggregate",
						source: "task",
						measures: [{ id: "p50", measure: "task.cycleP50" }],
						time: { ...CLOSED, compare: "previous_period" },
					},
				},
			},
			cycleSlow: {
				kind: "number",
				title: "Slowest tenth take over",
				queries: {
					main: {
						kind: "aggregate",
						source: "task",
						measures: [{ id: "p90", measure: "task.cycleP90" }],
						time: { ...CLOSED, compare: "previous_period" },
					},
				},
			},
			doneRate: {
				kind: "number",
				title: "Share of new tasks done",
				queries: {
					main: {
						kind: "aggregate",
						source: "task",
						measures: [{ id: "r", measure: "task.doneRate" }],
						time: { dimension: "task.createdAt", range: LAST_30_DAYS },
					},
				},
			},
			throughput: {
				kind: "bar",
				title: "Closed weekly, by priority",
				queries: {
					main: {
						kind: "aggregate",
						source: "task",
						measures: [{ id: "n", measure: "task.done" }],
						dimensions: [{ id: "p", member: "task.priority" }],
						time: CLOSED_WEEKLY,
						fill: "zero",
					},
				},
			},
			cycleTrend: {
				kind: "line",
				title: "Weekly time to close",
				queries: {
					main: {
						kind: "aggregate",
						source: "task",
						measures: [
							{ id: "p50", measure: "task.cycleP50", label: "Median" },
							{ id: "p90", measure: "task.cycleP90", label: "90th percentile" },
						],
						time: CLOSED_WEEKLY,
					},
				},
			},
			cycleByPriority: {
				kind: "bar",
				title: "Time to close by priority",
				queries: {
					main: {
						kind: "aggregate",
						source: "task",
						measures: [
							{ id: "p50", measure: "task.cycleP50", label: "Median" },
							{ id: "p90", measure: "task.cycleP90", label: "90th percentile" },
						],
						dimensions: [{ id: "p", member: "task.priority" }],
						time: CLOSED,
					},
				},
				display: { against: "p90" },
			},
			// Each step is a count of the period's new tasks that got at least that far.
			funnel: {
				kind: "funnel",
				title: "How far new tasks got",
				queries: {
					main: {
						kind: "aggregate",
						source: "task",
						measures: [
							{ id: "opened", measure: "task.count", label: "Opened" },
							{
								id: "started",
								measure: "task.count",
								label: "Started",
								filter: {
									id: "f1",
									member: "task.status",
									op: "in",
									values: ["doing", "review", "done"],
								},
							},
							{
								id: "review",
								measure: "task.count",
								label: "Reached review",
								filter: { id: "f2", member: "task.status", op: "in", values: ["review", "done"] },
							},
							{ id: "done", measure: "task.done", label: "Done" },
						],
						time: { dimension: "task.createdAt", range: LAST_30_DAYS },
					},
				},
			},
			byTeam: {
				kind: "multiples",
				title: "Closed weekly, per team",
				queries: {
					main: {
						kind: "aggregate",
						source: "task",
						measures: [{ id: "n", measure: "task.done" }],
						dimensions: [{ id: "team", member: "task.project.team" }],
						time: CLOSED_WEEKLY,
						fill: "zero",
					},
				},
			},
		},
		controls: TASK_CONTROLS,
	}),
};
