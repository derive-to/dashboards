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

/** A table of a source, by the schema it is in and its own name. */
export type DbTableName = { schema: string; name: string };

/** What `init` and `check` read from a source. */
export interface IntrospectingConnection extends QueryConnection {
	/** What the source says about every table the login can see. */
	introspect(): Promise<DbSchema>;
	/**
	 * What the source says about `tables` alone: each as `introspect` gives it, one that is not
	 * there left out, and no other table. A connection that has this reads what it is asked for
	 * and not the whole catalog. The built-in connections have it; one written without it reads
	 * every table with `introspect`, and its type says so.
	 */
	introspectTables?(tables: readonly DbTableName[]): Promise<DbSchema>;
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

/** A connection that reads the tables it is asked for alone, as each built-in connection does. */
export type TableIntrospectingConnection = IntrospectingConnection &
	Required<Pick<IntrospectingConnection, "introspectTables">>;
