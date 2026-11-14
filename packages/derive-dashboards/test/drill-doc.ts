import type { Doc } from "@derive-to/dashboards-core";
import { defineModel } from "@derive-to/dashboards-core";

/** The task tracker's model and its one dashboard, for the drill tests. */
export const model = defineModel({
	version: 1,
	tenant: { keys: ["org"] },
	sources: {
		team: {
			table: "team",
			in: "main",
			key: ["id"],
			tenant: { columns: { org: "org_id" } },
			policy: "all",
			measures: { count: { kind: "count", merge: "sum" } },
			dimensions: { name: { kind: "string", column: "name", collation: "binary" } },
		},
		note: {
			table: "note",
			in: "main",
			key: ["id"],
			tenant: { columns: { org: "org_id" } },
			policy: "all",
			drill: false,
			measures: { count: { kind: "count", merge: "sum" } },
			dimensions: { kind: { kind: "string", column: "kind", collation: "binary" } },
		},
		/** Its key's column is read by a sensitive field: items never carry the key. */
		badge: {
			table: "badge",
			in: "main",
			key: ["id"],
			tenant: { columns: { org: "org_id" } },
			policy: "all",
			measures: { count: { kind: "count", merge: "sum" } },
			dimensions: {
				kind: { kind: "string", column: "kind", collation: "binary" },
				code: { kind: "string", column: "id", collation: "binary", sensitive: true },
			},
		},
		task: {
			table: "task",
			in: "main",
			key: ["id"],
			time: "createdAt",
			tenant: { columns: { org: "org_id" } },
			policy: "all",
			drill: { prefer: ["team", "priority"] },
			joins: { team: { to: "team", on: [["team_id", "id"]], relationship: "many_to_one" } },
			measures: {
				count: { kind: "count", merge: "sum", label: "Tasks" },
				owners: { kind: "count", distinct: "title", merge: "none" },
				open: {
					kind: "count",
					where: { member: "task.status", op: "notEquals", values: ["done"] },
					merge: "sum",
				},
			},
			dimensions: {
				status: { kind: "string", column: "status", collation: "binary" },
				priority: { kind: "string", column: "priority", collation: "binary" },
				title: { kind: "string", column: "title", collation: "binary" },
				owner: { kind: "string", column: "owner", collation: "binary", sensitive: true },
				body: { kind: "string", column: "body", collation: "binary", drill: false },
				createdAt: { kind: "time", column: "created_at", storage: "timestamptz" },
			},
		},
	},
});

const query = (more: object) => ({
	kind: "aggregate" as const,
	source: "task",
	measures: [{ id: "n", measure: "task.count" }],
	...more,
});

export const doc: Doc = {
	specVersion: 1,
	meta: { title: "Tasks" },
	tabs: [{ id: "main", title: "Main", layout: [{ widget: "byStatus", x: 0, y: 0, w: 6, h: 4 }] }],
	widgets: {
		byStatus: {
			kind: "bar",
			title: "By status",
			queries: { main: query({ dimensions: [{ id: "s", member: "task.status" }] }) },
		},
		top: {
			kind: "bar",
			title: "Top status",
			queries: {
				main: query({ dimensions: [{ id: "s", member: "task.status" }], limit: 1, other: true }),
			},
		},
		two: {
			kind: "table",
			title: "Two lines",
			queries: {
				main: {
					...query({ dimensions: [{ id: "s", member: "task.status" }] }),
					measures: [
						{ id: "n", measure: "task.count" },
						{ id: "o", measure: "task.owners" },
					],
				},
			},
		},
		notes: {
			kind: "bar",
			title: "Notes",
			queries: {
				main: {
					kind: "aggregate",
					source: "note",
					measures: [{ id: "n", measure: "note.count" }],
					dimensions: [{ id: "k", member: "note.kind" }],
				},
			},
		},
		badges: {
			kind: "bar",
			title: "Badges",
			queries: {
				main: {
					kind: "aggregate",
					source: "badge",
					measures: [{ id: "n", measure: "badge.count" }],
					dimensions: [{ id: "k", member: "badge.kind" }],
				},
			},
		},
		perDay: {
			kind: "line",
			title: "Per day",
			queries: {
				main: query({
					time: {
						dimension: "task.createdAt",
						grain: "day",
						range: { from: "2026-11-01", to: "2026-11-05" },
					},
				}),
			},
		},
	},
	controls: [],
	scope: { bySource: {} },
};
