import { defineModel } from "derive-dashboards/core";

/** From opened to closed in seconds, which a duration is read in (`elapsed` is microseconds). */
const CYCLE_SECONDS = {
	op: "*",
	args: [{ elapsed: { start: "createdAt", end: "closedAt" } }, { lit: 0.000_001 }],
} as const;

/**
 * Acme Tasks, a made-up project tool. Each workspace is a tenant. Admins see everything in
 * their workspace; everyone else sees the projects of their own team, and the tasks in them.
 * Invoices are for admins only.
 */
export const acmeModel = defineModel({
	version: 1,
	tenant: { keys: ["org"] },
	policies: {
		teamProjects: {
			rules: [
				{ when: { roles: ["admin"] }, allow: "all" },
				{ allow: { column: "team", op: "equals", viewer: "attributes.team" } },
			],
		},
		adminsOnly: { rules: [{ when: { roles: ["admin"] }, allow: "all" }] },
	},
	sources: {
		person: {
			table: "person",
			in: "main",
			key: ["id"],
			tenant: { columns: { org: "org_id" } },
			policy: "all",
			measures: { count: { kind: "count", merge: "sum", label: "People" } },
			dimensions: {
				name: { kind: "string", column: "name", collation: "ci" },
				team: { kind: "string", column: "team", collation: "binary" },
			},
		},
		project: {
			table: "project",
			in: "main",
			key: ["id"],
			tenant: { columns: { org: "org_id" } },
			policy: "teamProjects",
			measures: { count: { kind: "count", merge: "sum", label: "Projects" } },
			dimensions: {
				name: { kind: "string", column: "name", collation: "binary" },
				team: { kind: "string", column: "team", collation: "binary" },
			},
		},
		task: {
			table: "task",
			in: "main",
			key: ["id"],
			time: "createdAt",
			noun: { one: "task", other: "tasks" },
			// Breakdown offers who has a task, then its priority, before the rest.
			drill: { prefer: ["assignee", "priority", "project"] },
			records: {
				order: [["createdAt", "desc"]],
				columns: ["status", "priority", "createdAt", "closedAt"],
			},
			tenant: { via: "project" },
			policy: { via: "project" },
			joins: {
				project: { to: "project", on: [["project_id", "id"]], relationship: "many_to_one" },
				assignee: { to: "person", on: [["assignee_id", "id"]], relationship: "many_to_one" },
			},
			measures: {
				count: { kind: "count", merge: "sum", label: "Tasks" },
				open: {
					kind: "count",
					where: { member: "task.status", op: "notEquals", values: ["done"] },
					merge: "sum",
					label: "Open tasks",
				},
				done: {
					kind: "count",
					where: { member: "task.status", op: "equals", values: ["done"] },
					merge: "sum",
					label: "Done",
					// More tasks done is plainly better, so a change of it is drawn green or red.
					better: "higher",
				},
				// A ratio: its drill lists every task, each done one marked, with "Only Done".
				doneRate: {
					kind: "ratio",
					numerator: "done",
					denominator: "count",
					merge: "none",
					label: "Done rate",
					format: "percent",
					better: "higher",
				},
				hours: {
					kind: "sum",
					of: "hours",
					numeric: { scale: 2, stored: "decimal" },
					merge: "sum",
					label: "Hours logged",
				},
				avgHours: {
					kind: "avg",
					of: "hours",
					numeric: { scale: 2, stored: "decimal" },
					merge: "none",
					label: "Hours per task",
				},
				cycleP50: {
					kind: "percentile",
					of: CYCLE_SECONDS,
					format: "duration",
					p: 50,
					merge: "none",
					label: "Median cycle time",
				},
				cycleP90: {
					kind: "percentile",
					of: CYCLE_SECONDS,
					format: "duration",
					p: 90,
					merge: "none",
					label: "Cycle time, 90th percentile",
				},
			},
			dimensions: {
				status: {
					kind: "string",
					column: "status",
					collation: "binary",
					values: ["todo", "doing", "review", "done"],
					tones: { done: "positive", review: "warning" },
				},
				priority: {
					kind: "string",
					column: "priority",
					collation: "binary",
					values: ["low", "medium", "high", "urgent"],
					tones: { urgent: "negative", high: "warning" },
				},
				// A drill breaks hours down by these edges: "< 2", "2 to 8", "8 or more".
				hoursLogged: {
					kind: "number",
					column: "hours",
					label: "Hours",
					buckets: [2, 8],
					format: { unit: "h" },
				},
				createdAt: { kind: "time", column: "created_at", storage: "timestamptz" },
				closedAt: { kind: "time", column: "closed_at", storage: "timestamptz" },
			},
		},
		invoice: {
			table: "invoice",
			in: "main",
			key: ["id"],
			time: "issuedOn",
			tenant: { columns: { org: "org_id" } },
			policy: "adminsOnly",
			noun: { one: "invoice", other: "invoices" },
			records: { title: "number" },
			measures: {
				count: { kind: "count", merge: "sum", label: "Invoices" },
				revenue: {
					kind: "sum",
					of: "amount_cents",
					numeric: { scale: 2, stored: "minor_units" },
					unit: "USD",
					merge: "sum",
					label: "Revenue",
					better: "higher",
				},
			},
			dimensions: {
				plan: {
					kind: "string",
					column: "plan",
					collation: "binary",
					values: ["starter", "team", "business"],
				},
				number: { kind: "string", column: "id", collation: "binary", label: "Invoice" },
				issuedOn: { kind: "time", column: "issued_on", storage: "date" },
			},
		},
	},
});
