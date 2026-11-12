import type { Dialect } from "../engine/dialect";
import type { RunOptions } from "./provider";

/** SQL text with its parameters, built by a dialect. Never concatenated from user input. */
export type Sql = { text: string; params: readonly Param[] };
export type Param = string | number | boolean | null | Uint8Array;

export type ColumnType =
	| "text"
	| "integer"
	| "bigint"
	| "numeric"
	| "float"
	| "boolean"
	| "timestamptz"
	| "timestamp"
	| "date"
	| "json"
	| "bytes"
	| "other";

/** What a source reports about its own tables, so `init` and `check` need no guessing. */
export type DbSchema = {
	tables: readonly {
		schema?: string;
		name: string;
		kind: "table" | "view" | "materialized_view" | "foreign";
		columns: readonly {
			name: string;
			type: ColumnType;
			nullable: boolean;
			collation?: string;
			precision?: number;
			scale?: number;
		}[];
		/** Unique keys, composite and partial, with the partial predicate. */
		keys: readonly { columns: readonly string[]; primary: boolean; where?: string }[];
		foreignKeys: readonly {
			columns: readonly string[];
			references: { table: string; columns: readonly string[] };
		}[];
		checks: readonly string[];
		rowEstimate?: number;
	}[];
};

export type PlanNode = {
	label: string;
	cost?: number;
	rows?: number;
	children: readonly PlanNode[];
};

/** One connection, read-only, one snapshot. Decoding is lossless: big numbers arrive as text. */
export interface ReadSession {
	/** Rows as arrays of the driver's values, in select order. */
	run(sql: Sql): Promise<{ rows: readonly (readonly unknown[])[] }>;
}

/** A physical connection the model's sources read from. */
export interface QuerySource {
	readonly id: string;
	readonly dialect: Dialect;
	/** Runs `fn` in one read-only session: one snapshot where the database gives one. */
	session<T>(
		run: RunOptions,
		fn: (session: ReadSession) => Promise<T>,
	): Promise<{ value: T; consistency: "snapshot" | "statement" }>;
}

/** What `init` and `check` read from a source. */
export interface IntrospectingSource extends QuerySource {
	introspect(): Promise<DbSchema>;
	/** Changes when the relevant catalog changes. */
	catalogVersion(): Promise<string>;
	explain(sql: Sql): Promise<PlanNode>;
}
