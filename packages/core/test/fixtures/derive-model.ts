import { defineModel } from "../../src/index";

/**
 * A hand-written model of Derive's own schema, the first host. Owners only: an owner sees
 * artifacts shared with the workspace, and every job except another person's built-in-agent
 * job. Everything else has no rule, so it returns no rows.
 */
export const deriveModel = defineModel({
	version: 1,
	tenant: { keys: ["org"] },
	policies: {
		ownerArtifacts: {
			rules: [
				{
					when: { roles: ["owner"] },
					allow: { column: "workspace_access", op: "equals", values: ["member"] },
				},
			],
		},
		ownerJobs: {
			rules: [
				{
					when: { roles: ["owner"] },
					allow: {
						any: [
							{ column: "agent_id", op: "notEquals", values: ["derive"] },
							{ column: "asked_by", op: "equals", viewer: "id" },
						],
					},
				},
			],
		},
	},
	sources: {
		artifact: {
			table: "artifact",
			in: "main",
			key: ["id"],
			time: "createdAt",
			tenant: { columns: { org: "org_id" } },
			policy: "ownerArtifacts",
			where: { member: "artifact.removedAt", op: "notSet", values: [] },
			measures: {
				count: { kind: "count", merge: "sum", label: "Artifacts" },
			},
			dimensions: {
				kind: { kind: "string", column: "kind", collation: "binary" },
				workspaceAccess: { kind: "string", column: "workspace_access", collation: "binary" },
				createdAt: { kind: "time", column: "created_at", storage: "text_parseable" },
				removedAt: { kind: "time", column: "removed_at", storage: "text_parseable" },
			},
		},
		version: {
			table: "version",
			in: "main",
			key: ["id"],
			time: "createdAt",
			tenant: { via: "artifact" },
			policy: { via: "artifact" },
			joins: {
				artifact: { to: "artifact", on: [["artifact_id", "id"]], relationship: "many_to_one" },
			},
			measures: {
				count: { kind: "count", merge: "sum", label: "Versions" },
				artifacts: {
					kind: "count",
					distinct: "artifact_id",
					merge: "none",
					label: "Artifacts published",
				},
			},
			dimensions: {
				source: { kind: "string", column: "source", collation: "binary" },
				createdAt: { kind: "time", column: "created_at", storage: "text_parseable" },
			},
		},
		comment: {
			table: "comment",
			in: "main",
			key: ["id"],
			time: "createdAt",
			tenant: { via: "artifact" },
			policy: { via: "artifact" },
			joins: {
				artifact: { to: "artifact", on: [["artifact_id", "id"]], relationship: "many_to_one" },
			},
			measures: {
				count: { kind: "count", merge: "sum", label: "Comments" },
				openThreads: {
					kind: "count",
					distinct: "thread_id",
					where: { member: "comment.state", op: "equals", values: ["open"] },
					merge: "none",
					label: "Open threads",
				},
			},
			dimensions: {
				state: { kind: "string", column: "state", collation: "binary" },
				createdAt: { kind: "time", column: "created_at", storage: "text_parseable" },
			},
		},
		view: {
			table: "view",
			in: "main",
			key: ["id"],
			time: "createdAt",
			tenant: { via: "artifact" },
			policy: { via: "artifact" },
			joins: {
				artifact: { to: "artifact", on: [["artifact_id", "id"]], relationship: "many_to_one" },
			},
			measures: {
				count: { kind: "count", merge: "sum", label: "Views" },
				viewers: { kind: "count", distinct: "viewer", merge: "none", label: "Viewers" },
			},
			dimensions: {
				viewerKind: { kind: "string", column: "viewer_kind", collation: "binary" },
				createdAt: { kind: "time", column: "created_at", storage: "text_parseable" },
			},
		},
		view_read: {
			table: "view_read",
			in: "main",
			key: ["artifact_id", "viewer"],
			time: "createdAt",
			tenant: { via: "artifact" },
			policy: { via: "artifact" },
			joins: {
				artifact: { to: "artifact", on: [["artifact_id", "id"]], relationship: "many_to_one" },
			},
			measures: {
				count: { kind: "count", merge: "sum", label: "Confirmed reads" },
			},
			dimensions: {
				createdAt: { kind: "time", column: "created_at", storage: "text_parseable" },
			},
		},
		agent: {
			table: "agent",
			in: "main",
			key: ["id"],
			tenant: { columns: { org: "org_id" } },
			policy: { rules: [{ when: { roles: ["owner"] }, allow: "all" }] },
			measures: {
				count: { kind: "count", merge: "sum", label: "Agents" },
			},
			dimensions: {
				name: { kind: "string", column: "name", collation: "ci" },
			},
		},
		job: {
			table: "job",
			in: "main",
			key: ["id"],
			time: "createdAt",
			tenant: { columns: { org: "org_id" } },
			policy: "ownerJobs",
			joins: {
				agent: { to: "agent", on: [["agent_id", "id"]], relationship: "many_to_one" },
			},
			measures: {
				count: { kind: "count", merge: "sum", label: "Jobs" },
				spend: {
					kind: "sum",
					of: "cost_micro_usd",
					numeric: { scale: 6, stored: "minor_units" },
					unit: "USD",
					merge: "sum",
					label: "Model spend",
				},
				durationP50: {
					kind: "percentile",
					of: { elapsed: { start: "startedAt", end: "finishedAt" } },
					p: 50,
					merge: "none",
					label: "Median duration",
				},
			},
			dimensions: {
				status: { kind: "string", column: "status", collation: "binary" },
				kind: { kind: "string", column: "kind", collation: "binary" },
				createdAt: { kind: "time", column: "created_at", storage: "text_parseable" },
				startedAt: { kind: "time", column: "started_at", storage: "text_parseable" },
				finishedAt: { kind: "time", column: "finished_at", storage: "text_parseable" },
			},
		},
	},
});
