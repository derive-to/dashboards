import { defineModel } from "../../src/index";

/* oxlint-disable unicorn/no-thenable -- the model's case branch names its result "then" */

/**
 * A model that holds every kind of object a model can: each measure and dimension kind, each
 * filter node, each expression, each tenant and policy binding, and every hint.
 */
export const everyShape = defineModel({
	version: 1,
	tenant: { keys: ["org"] },
	policies: {
		team: {
			rules: [
				{
					name: "staff",
					when: { channel: "user", roles: ["admin"], attribute: { key: "level", in: ["staff"] } },
					allow: "all",
				},
				{
					allow: {
						any: [
							{ column: "team", op: "equals", viewer: "attributes.team" },
							{ not: { column: "archived", op: "equals", values: [true] } },
							{ all: [{ column: "kind", op: "in", values: ["open"] }] },
						],
					},
				},
			],
		},
	},
	sources: {
		project: {
			table: "project",
			schema: "public",
			in: "main",
			key: ["id"],
			time: "createdAt",
			tenant: { columns: { org: "org_id" } },
			policy: "team",
			noun: { one: "project", other: "projects" },
			records: { order: [["createdAt", "desc"]], columns: ["name"], title: "name", key: "hide" },
			limits: { maxWindowDays: 400 },
			drill: { prefer: ["name"] },
			where: {
				all: [
					{ member: "project.name", op: "set", values: [] },
					{ any: [{ not: { member: "project.name", op: "equals", values: ["x"] } }] },
					{
						some: {
							join: "tasks",
							where: { member: "task.status", op: "equals", values: ["open"] },
						},
					},
					{
						none: {
							join: "tasks",
							where: { member: "task.status", op: "equals", values: ["lost"] },
						},
					},
				],
			},
			segments: { named: { member: "project.name", op: "startsWith", values: ["A"] } },
			joins: { tasks: { to: "task", on: [["id", "project_id"]], relationship: "one_to_many" } },
			measures: {
				count: {
					kind: "count",
					merge: "sum",
					label: "Projects",
					where: { member: "project.name", op: "set", values: [] },
				},
				budget: {
					kind: "sum",
					merge: "sum",
					numeric: { scale: 2, stored: "decimal" },
					unit: "USD",
					of: "budget",
				},
				spend: {
					kind: "sum",
					merge: "sum",
					numeric: "float",
					of: { op: "+", args: [{ col: "a" }, { op: "*", args: [{ lit: 2 }, { col: "b" }] }] },
				},
				least: { kind: "min", merge: "min", numeric: "float", of: "hours" },
				mean: { kind: "avg", merge: "none", numeric: "float", of: "hours" },
				p90: {
					kind: "percentile",
					p: 90,
					merge: "none",
					of: { elapsed: { start: "createdAt", end: "closedAt" } },
					format: "duration",
				},
				rate: {
					kind: "ratio",
					merge: "none",
					numerator: "count",
					denominator: "count",
					format: "percent",
				},
			},
			dimensions: {
				name: {
					kind: "string",
					column: "name",
					collation: "binary",
					values: ["A", "B"],
					search: true,
					tones: { A: "positive" },
				},
				size: {
					kind: "number",
					column: "size",
					format: { unit: "USD", minor: true },
					buckets: [10, 100],
				},
				done: { kind: "boolean", column: "done" },
				createdAt: { kind: "time", column: "created_at", storage: "timestamptz" },
				closedAt: {
					kind: "time",
					column: "closed_at",
					storage: {
						timestamp: { zone: "UTC", ambiguous: "earlier", nonexistent: "shift_forward" },
					},
				},
				loggedAt: {
					kind: "time",
					column: "logged_at",
					storage: { iso_utc_fixed: { constraint: "logged_at_iso", fractionDigits: 3 } },
				},
				band: {
					kind: "bucket",
					of: "size",
					edges: [10, 100],
					labels: ["small", "mid", "big"],
				},
				tag: {
					kind: "expr",
					type: "string",
					expr: {
						case: [
							{
								when: { left: { fn: "length", args: [{ col: "name" }] }, op: "gt", values: [3] },
								// biome-ignore lint/suspicious/noThenProperty: the model's case branch names its result "then"
								then: { lit: "long" },
							},
						],
						else: { fn: "coalesce", args: [{ col: "tag" }, { lit: "none" }] },
					},
				},
				month: { kind: "expr", type: "number", expr: { datePart: "month", of: "createdAt" } },
			},
		},
		task: {
			in: "main",
			key: ["id"],
			tenant: { via: "project" },
			policy: { via: "project" },
			joins: {
				project: { to: "project", on: [["project_id", "id"]], relationship: "many_to_one" },
			},
			measures: { count: { kind: "count", merge: "sum" } },
			dimensions: {
				status: { kind: "string", column: "status", collation: "ci" },
				projectName: { kind: "ref", join: "project", label: "name" },
			},
		},
		currency: {
			in: "main",
			key: ["code"],
			tenant: { shared: true },
			policy: { rules: [{ allow: "all" }] },
			measures: { count: { kind: "count", merge: "sum" } },
			dimensions: {},
		},
	},
});
