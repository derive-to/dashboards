import { defineModel } from "../src/index";

/**
 * Tasks with a team and an agent's name that compare without case, a status that does not,
 * and measures that add up across groups (count, exact sum and average, a ratio of them) and
 * that do not (a distinct count, a float sum).
 */
export const ciModel = defineModel({
	version: 1,
	tenant: { keys: ["org"] },
	sources: {
		agent: {
			table: "agent",
			in: "main",
			key: ["id"],
			tenant: { columns: { org: "org_id" } },
			policy: "all",
			measures: { count: { kind: "count", merge: "sum" } },
			dimensions: { name: { kind: "string", column: "name", collation: "ci" } },
		},
		task: {
			table: "task",
			in: "main",
			key: ["id"],
			time: "at",
			tenant: { columns: { org: "org_id" } },
			policy: "all",
			joins: { agent: { to: "agent", on: [["agent_id", "id"]], relationship: "many_to_one" } },
			measures: {
				count: { kind: "count", merge: "sum" },
				hours: {
					kind: "sum",
					of: "hours",
					numeric: { scale: 0, stored: "minor_units" },
					merge: "sum",
				},
				avgHours: {
					kind: "avg",
					of: "hours",
					numeric: { scale: 0, stored: "minor_units" },
					merge: "none",
				},
				perTask: { kind: "ratio", numerator: "hours", denominator: "count", merge: "none" },
				people: { kind: "count", distinct: "person", merge: "none" },
				score: { kind: "sum", of: "score", numeric: "float", merge: "sum" },
			},
			dimensions: {
				team: { kind: "string", column: "team", collation: "ci" },
				status: { kind: "string", column: "status", collation: "binary" },
				at: { kind: "time", column: "at", storage: "timestamptz" },
			},
		},
	},
});
