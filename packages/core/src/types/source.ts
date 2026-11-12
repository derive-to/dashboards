import type { TimeStorage } from "../model/types";
import type { LinearTerm } from "../model/validate/expr";
import type { Calendar, Cell, Grain } from "../query/types";
import type { Micros } from "../time/instant";
import type { RunOptions } from "./provider";

/** SQL text with its parameters, built by a dialect. Never concatenated from user input. */
export type Sql = { text: string; params: readonly Param[] };
export type Param = string | number | boolean | null | Uint8Array;
export type ParamType = "text" | "integer" | "numeric" | "boolean" | "timestamp" | "bytes";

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
	run(
		sql: Sql,
	): Promise<{ columns: readonly { name: string; type: ColumnType }[]; rows: Cell[][] }>;
}

/** A physical connection the model's sources read from. */
export interface QuerySource {
	readonly id: string;
	readonly dialect: Dialect;
	readonly concurrency: number;
	session<T>(
		run: RunOptions,
		fn: (session: ReadSession) => Promise<T>,
	): Promise<{ value: T; consistency: "snapshot" | "statement" }>;
	introspect(): Promise<DbSchema>;
	/** Changes when the relevant catalog changes. */
	catalogVersion(): Promise<string>;
	explain(sql: Sql): Promise<PlanNode>;
}

/** A span of instants that share one zone offset, so time buckets can be computed in SQL. */
export type OffsetSegment = { from: Micros; to: Micros; offsetMinutes: number };

export type MeasureKind = "count" | "count_distinct" | "sum" | "min" | "max" | "avg" | "percentile";
export type NumericKind =
	| "float"
	| { exact: true; scale: number; stored: "decimal" | "minor_units" };

/**
 * Everything engine-specific about SQL. The planner builds every statement through this
 * interface, so a later engine is an implementation of it. A method that cannot be done
 * exactly returns null, and the query is refused instead of approximated.
 */
export interface Dialect {
	readonly id: "postgres" | "sqlite";
	readonly features: {
		groupingSets: boolean;
		exportedSnapshot: boolean;
		statementTimeout: boolean;
	};
	quoteIdent(name: string): string;
	param(index: number, type: ParamType): string;
	timeBucket(expr: Sql, grain: Grain, calendar: Calendar, segments: readonly OffsetSegment[]): Sql;
	timeRange(column: Sql, storage: TimeStorage, from: Micros, to: Micros): Sql;
	/** Null for a value that is not valid, never an error. */
	tryCastTime(expr: Sql, storage: TimeStorage): Sql;
	aggregate(measure: MeasureKind, terms: readonly LinearTerm[], numeric: NumericKind): Sql | null;
	filtered(aggregate: Sql, where: Sql): Sql;
	equals(a: Sql, b: Sql, collation: "binary" | "ci"): Sql | null;
	/** Group keys match even when null. */
	nullSafeEquals(a: Sql, b: Sql): Sql;
	/** A literal substring: wildcard characters are escaped. */
	contains(expr: Sql, literal: Param, collation: "binary" | "ci"): Sql | null;
	startsWith(expr: Sql, literal: Param, collation: "binary" | "ci"): Sql | null;
	/** Code-point order, or the folded value for "ci". Used by every string comparison. */
	orderKey(expr: Sql, collation: "binary" | "ci"): Sql | null;
	/** The text-time grammar and field ranges, in integer arithmetic. */
	validTime(expr: Sql): Sql;
	fold(expr: Sql): Sql | null;
	semiJoin(outerKeys: readonly Sql[], subquery: Sql, negate: boolean): Sql;
}
