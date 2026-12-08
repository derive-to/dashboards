import type { MetaResponse } from "@derive-to/dashboards-core";

/** A viewer's meta for a small task tracker: tasks with a time, a status and an assignee. */
export const META: MetaResponse = {
	sources: [
		{
			name: "task",
			label: "Task",
			description: "Work to do, one row for each task.",
			measures: [
				{ id: "task.count", label: "Tasks", type: "int", aggregate: "count" },
				{ id: "task.hours", label: "Hours logged", type: "decimal", aggregate: "sum" },
			],
			dimensions: [
				{ id: "task.status", label: "Status", type: "string", values: "lookup" },
				{ id: "task.createdAt", label: "Created", type: "time" },
			],
			joins: [{ name: "assignee", label: "Assignee", source: "person" }],
		},
		{
			name: "person",
			label: "Person",
			measures: [{ id: "person.count", label: "People", type: "int", aggregate: "count" }],
			dimensions: [{ id: "person.name", label: "Name", type: "string" }],
			joins: [],
		},
		{
			name: "invoice",
			label: "Invoice",
			measures: [
				{ id: "invoice.revenue", label: "Revenue", type: "decimal", aggregate: "sum", unit: "USD" },
			],
			dimensions: [{ id: "invoice.issuedOn", label: "Issued on", type: "time" }],
			joins: [],
		},
	],
};
