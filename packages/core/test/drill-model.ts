import { defineModel } from "../src/index";

/** The model the drill unit tests share. */
export const model = defineModel({
	version: 1,
	sources: {
		person: {
			in: "main",
			key: ["id"],
			measures: {},
			dimensions: {
				name: { kind: "string", column: "name", collation: "ci" },
				email: { kind: "string", column: "email", collation: "binary", sensitive: true },
			},
		},
		task: {
			in: "main",
			key: ["id"],
			time: "createdAt",
			drill: { prefer: ["assignee", "priority"] },
			joins: {
				assignee: { to: "person", on: [["assignee_id", "id"]], relationship: "many_to_one" },
			},
			measures: {
				count: { kind: "count", merge: "sum" },
				logged: { kind: "sum", of: "hours", numeric: "float", merge: "sum" },
				avgHours: { kind: "avg", of: "hours", numeric: "float", merge: "none" },
				people: { kind: "count", distinct: "assignee_id", merge: "none" },
				rate: { kind: "ratio", numerator: "count", denominator: "count", merge: "none" },
			},
			dimensions: {
				status: {
					kind: "string",
					column: "status",
					collation: "binary",
					values: ["open", "done"],
					tones: { done: "positive" },
				},
				priority: { kind: "string", column: "priority", collation: "binary" },
				hours: { kind: "number", column: "hours", format: { unit: "h" } },
				assigneeId: { kind: "string", column: "assignee_id", collation: "binary" },
				body: { kind: "string", column: "body", collation: "binary", drill: false },
				secret: { kind: "string", column: "secret", collation: "binary", hidden: true },
				createdAt: { kind: "time", column: "created_at", storage: "timestamptz" },
				closedAt: { kind: "time", column: "closed_at", storage: "timestamptz" },
			},
		},
	},
});
