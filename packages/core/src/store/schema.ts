/**
 * The library's own tables, as data: one schema. The adapters, `createTables` and `generate`
 * all read this one definition, so the tables an adapter writes and the tables made cannot drift.
 * Every table is prefixed `dd_`, so it never collides with a host's own `dashboard` table.
 */

export type FieldType = "string" | "integer" | "boolean" | "json" | "timestamp";
export type Field = {
	type: FieldType;
	nullable?: true;
	/**
	 * The value rows already there get when the column is added to an older table. A required
	 * column added after the first release must have one; a test holds every release to it.
	 */
	default?: string | number | boolean;
};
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
	/**
	 * One row per dashboard. Title and description are projections of the current version's meta.
	 * `current_version` is null until the first publish: a new dashboard that is only a draft, or
	 * a built-in a workspace has started to customize, which keeps serving the built-in.
	 */
	dd_dashboard: {
		fields: {
			id: text,
			tenant: json,
			tenant_hash: text,
			key: optionalText,
			title: text,
			description: optionalText,
			owner_id: text,
			owner_kind: text,
			current_version: { type: "integer", nullable: true },
			default_of: optionalText,
			/** The client's id for the request that made a new dashboard, so a retry makes it once. */
			request_id: optionalText,
			/** A hash of the document that request made, so the same id sent for another is refused. */
			request_digest: optionalText,
			archived_at: { type: "timestamp", nullable: true },
			created_at: at,
			updated_at: at,
		},
		primaryKey: ["id"],
		unique: [
			{ name: "dd_dashboard_key", fields: ["tenant_hash", "key"], whereNull: "archived_at" },
			{
				name: "dd_dashboard_request",
				fields: ["tenant_hash", "owner_kind", "owner_id", "request_id"],
			},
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
			based_on: { type: "integer", nullable: true },
			restored_from: { type: "integer", nullable: true },
			message: optionalText,
			/** The steps it was made in on the version before, so its author can take one back after. */
			edits: { type: "json", nullable: true },
			created_at: at,
		},
		primaryKey: ["id"],
		unique: [
			{ name: "dd_dashboard_version_n", fields: ["dashboard_id", "n"] },
			{ name: "dd_dashboard_version_request", fields: ["dashboard_id", "request_id"] },
		],
	},
	/** Each whole save that changed nothing: it made no version, and a retry of it answers the same. */
	dd_dashboard_unchanged: {
		fields: {
			dashboard_id: text,
			author_kind: text,
			author_id: text,
			request_id: text,
			/** The version it found as it was given. */
			version: integer,
			/** A hash of the document given, so the same id sent for another is refused. */
			digest: text,
			created_at: at,
		},
		primaryKey: ["dashboard_id", "author_kind", "author_id", "request_id"],
	},
	/**
	 * One draft per dashboard and author, reused across publishes: `state` is open while it
	 * is being edited; `generation` counts its edits, so a client holding an old one is told.
	 */
	dd_dashboard_draft: {
		fields: {
			id: text,
			dashboard_id: text,
			tenant_hash: text,
			author_id: text,
			author_kind: text,
			generation: integer,
			state: text,
			revision: integer,
			base_version: integer,
			spec: json,
			/** The publish that closed it without changes, so a retry of that publish is answered. */
			closed_by: optionalText,
			/** The document it started from; the draft is this with its commands applied, so Undo replays them. */
			base_spec: json,
			/**
			 * The version and document the draft first started from, kept once a decision in review
			 * moves it onto a newer one: the changes both made still show until it is published.
			 */
			origin_version: { type: "integer", nullable: true },
			origin_spec: { type: "json", nullable: true },
			/** An agent's draft: the person it acts for. An agent keeps one draft per person. */
			for_id: optionalText,
			/** How many edits Undo can step back through: kept here so an edit reads no history. */
			steps: integer,
			/** The widgets the draft's commands name; a move of any other is room made for them. */
			named: json,
			/** The sequence number the draft's next command takes. */
			next_seq: integer,
			updated_at: at,
		},
		primaryKey: ["id"],
		unique: [
			{
				name: "dd_dashboard_draft_author",
				fields: ["dashboard_id", "author_kind", "author_id"],
			},
		],
		/** A person's open drafts in their tenant, for the dashboard list, without a scan of every tenant's. */
		indexes: [
			{
				name: "dd_dashboard_draft_open",
				fields: ["tenant_hash", "author_kind", "author_id", "state"],
			},
		],
	},
	/**
	 * The commands a draft applied, in order, with their bodies: a retry is acknowledged and
	 * never applied twice, and a publish on top of a newer version replays them.
	 */
	dd_dashboard_draft_command: {
		fields: {
			draft_id: text,
			command_id: text,
			digest: text,
			body: json,
			/** The step the command is part of: the revision its first command was applied at. */
			revision: integer,
			seq: integer,
			/** Who made it, when not the draft's author: an agent on the draft of its person. */
			by_id: optionalText,
			created_at: at,
		},
		primaryKey: ["draft_id", "command_id"],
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
} as const satisfies Record<string, TableDef>;

export type TableName = keyof typeof TABLES;
