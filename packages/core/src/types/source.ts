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
	/** When given, unqualified tables and init proposals come from this schema. */
	defaultSchema?: string;
	tables: readonly {
		schema?: string;
		name: string;
		/** `query`: a source's own sql, described by its connection under `sql:<source>`. */
		kind: "table" | "view" | "materialized_view" | "foreign" | "query";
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
			/** `schema` is the target table's own, where the source says it: two schemas may hold one name. */
			references: { schema?: string; table: string; columns: readonly string[] };
		}[];
		checks: readonly string[];
		rowEstimate?: number;
	}[];
};

/** One connection, read-only, one snapshot. Decoding is lossless: big numbers arrive as text. */
export interface ReadSession {
	/** Rows as arrays of the driver's values, in select order. */
	run(sql: Sql): Promise<{ rows: readonly (readonly unknown[])[] }>;
	/**
	 * True when statements may run at once: each is its own (no shared transaction or client),
	 * so a tile's independent statements go out together.
	 */
	readonly concurrent?: boolean;
}

/** A physical connection the model's sources read from. */
export interface QueryConnection {
	readonly id: string;
	readonly dialect: Dialect;
	/** Runs `fn` in one read-only session: one snapshot where the database gives one. */
	session<T>(
		run: RunOptions,
		fn: (session: ReadSession) => Promise<T>,
	): Promise<{ value: T; consistency: "snapshot" | "statement" }>;
}

/** What `introspect` is asked to read. */
export type IntrospectOptions = {
	/**
	 * The tables to read, each by its schema and name. One that is not there is left out. Left
	 * out altogether, every table the login can see is read.
	 */
	tables?: readonly { schema: string; name: string }[];
};

/** What `init` and `check` read from a source. */
export interface IntrospectingConnection extends QueryConnection {
	/**
	 * What the source says about its tables. Given `tables`, the answer holds those and no
	 * others, each as it is when all are read, so a host that knows which tables it wants need
	 * not read a whole catalog.
	 */
	introspect(only?: IntrospectOptions): Promise<DbSchema>;
	/**
	 * The type of each of `columns` in the result of `sql`, a source's own query, read without
	 * running it over any row. Throws with the database's message when the query does not run
	 * or a column is not in its result.
	 */
	describe?(
		sql: string,
		columns: readonly string[],
	): Promise<DbSchema["tables"][number]["columns"]>;
	/** Changes when the relevant catalog changes. */
}
