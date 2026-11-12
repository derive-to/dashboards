/**
 * The library's own tables, as data. Migrations, the adapters and `generate` all read this one
 * definition, so the tables an adapter writes and the tables `migrate` creates cannot drift.
 * Every table is prefixed `dd_`, so it never collides with a host's own `dashboard` table.
 */

export type FieldType = "string" | "integer" | "boolean" | "json" | "timestamp";
export type Field = { type: FieldType; nullable?: true };
export type TableDef = {
	fields: Record<string, Field>;
	primaryKey: readonly string[];
	/** Unique keys; `whereNull` makes one partial: unique only among rows where that field is null. */
	unique?: readonly { name: string; fields: readonly string[]; whereNull?: string }[];
	indexes?: readonly { name: string; fields: readonly string[] }[];
};

const text = { type: "string" } as const;
const optionalText = { type: "string", nullable: true } as const;
const integer = { type: "integer" } as const;
const json = { type: "json" } as const;
const at = { type: "timestamp" } as const;

export const TABLES = {
	/** One row per dashboard. Title and description are projections of the current version's meta. */
	dd_dashboard: {
		fields: {
			id: text,
			tenant: json,
			tenant_hash: text,
			key: optionalText,
			title: text,
			description: optionalText,
			owner_id: text,
			current_version: integer,
			default_of: optionalText,
			archived_at: { type: "timestamp", nullable: true },
			created_at: at,
			updated_at: at,
		},
		primaryKey: ["id"],
		unique: [
			{ name: "dd_dashboard_key", fields: ["tenant_hash", "key"], whereNull: "archived_at" },
		],
		indexes: [{ name: "dd_dashboard_tenant", fields: ["tenant_hash"] }],
	},
	/** Every published version. Immutable. */
	dd_dashboard_version: {
		fields: {
			id: text,
			dashboard_id: text,
			tenant_hash: text,
			n: integer,
			spec: json,
			spec_version: integer,
			author_id: text,
			author_kind: text,
			request_id: text,
			message: optionalText,
			created_at: at,
		},
		primaryKey: ["id"],
		unique: [
			{ name: "dd_dashboard_version_n", fields: ["dashboard_id", "n"] },
			{ name: "dd_dashboard_version_request", fields: ["dashboard_id", "request_id"] },
		],
	},
	/** One draft per dashboard and author, kept across publishes. */
	dd_dashboard_draft: {
		fields: {
			id: text,
			dashboard_id: text,
			tenant_hash: text,
			author_id: text,
			generation: integer,
			state: text,
			revision: integer,
			base_version: integer,
			base_spec: json,
			spec: json,
			updated_at: at,
		},
		primaryKey: ["id"],
		unique: [{ name: "dd_dashboard_draft_author", fields: ["dashboard_id", "author_id"] }],
	},
	/** Commands a draft has applied, by id and digest, so a retry is acknowledged and never applied twice. */
	dd_dashboard_draft_command: {
		fields: { draft_id: text, command_id: text, digest: text, revision: integer, created_at: at },
		primaryKey: ["draft_id", "command_id"],
	},
	/** A stored three-way merge, fenced to the versions and draft revision that produced it. */
	dd_dashboard_merge: {
		fields: {
			id: text,
			dashboard_id: text,
			tenant_hash: text,
			author_id: text,
			base_version: integer,
			head_version: integer,
			draft_generation: integer,
			draft_revision: integer,
			result: json,
			created_at: at,
		},
		primaryKey: ["id"],
	},
	dd_saved_query: {
		fields: {
			id: text,
			tenant: json,
			tenant_hash: text,
			owner_id: text,
			title: text,
			query: json,
			display: { type: "json", nullable: true },
			revision: integer,
			created_at: at,
			updated_at: at,
		},
		primaryKey: ["id"],
		indexes: [{ name: "dd_saved_query_tenant", fields: ["tenant_hash"] }],
	},
	/** Off by default: one row per answered query, for `check --perf`. */
	dd_query_log: {
		fields: {
			id: text,
			tenant_hash: text,
			viewer_id: optionalText,
			query_hash: text,
			source: text,
			duration_ms: integer,
			rows: integer,
			cache: text,
			at,
		},
		primaryKey: ["id"],
		indexes: [{ name: "dd_query_log_at", fields: ["tenant_hash", "at"] }],
	},
	/** The migration ledger: one row per schema step applied. `migrate` creates it before anything else. */
	dd_migration: {
		fields: { unit: text, checksum: text, applied_at: at, applied_by: text },
		primaryKey: ["unit"],
	},
} as const satisfies Record<string, TableDef>;

export type TableName = keyof typeof TABLES;

export const LEDGER = "dd_migration" satisfies TableName;
