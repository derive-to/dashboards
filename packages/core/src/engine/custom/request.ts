// The custom data layer's contract: what the library asks a host's own data layer, and what
// the host answers. Plain data both ways, so a host in any language can serve it (the same
// shapes as JSON Schema: `customReadSchemas` in `derive-dashboards/core/schema`).

import type { DatePart, ExprFunction, Numeric, TimeStorage } from "../../model/types";
import type { Op } from "../../query/filter";
import type { Calendar, Cell, Grain } from "../../query/types";
import type { Column, IsoInstant, JoinName, Primitive, SourceName } from "../../types/primitives";

/** A to-one or to-many join, with what a host needs to follow it. */
export type ReadJoin = ReadRelation & {
	name: JoinName;
	to: SourceName;
	/** Pairs of [this row's column, the joined row's column], each equal and not null. */
	on: readonly (readonly [Column, Column])[];
};

/** A time column and how it is stored. A value that does not parse is no value. */
export type ReadTime = { column: Column; storage: TimeStorage };

/** The model's expression, with the time dimensions it names resolved to their columns. */
export type ReadExpr =
	| { col: Column }
	| { lit: Primitive }
	| { op: "+" | "-" | "*"; args: readonly [ReadExpr, ReadExpr] }
	| { fn: ExprFunction; args: readonly ReadExpr[] }
	| {
			case: readonly {
				when: { left: ReadExpr; op: Op; values: readonly Primitive[] };
				then: ReadExpr;
			}[];
			else?: ReadExpr;
	  }
	| { datePart: DatePart; of: ReadTime }
	| { elapsed: { start: ReadTime; end: ReadTime } };

/** How a dimension's value is read from a row of its own source. */
export type ReadValue =
	| { kind: "string"; column: Column; collation: "binary" | "ci" }
	| { kind: "number" | "boolean"; column: Column }
	/** A time dimension as a value is its stored value, as stored. */
	| { kind: "time"; column: Column; storage: TimeStorage }
	| { kind: "bucket"; of: Column; edges: readonly number[]; labels: readonly string[] }
	| { kind: "expr"; expr: ReadExpr; type: "string" | "number" | "boolean" };

/**
 * A dimension of the model. With `through`, its value is read from the one row the join
 * reaches that passes `seen` (the joined source's tenant, policy, where and locks); no such
 * row is no value.
 */
export type ReadField = {
	member: string;
	through?: { join: ReadJoin; seen: ReadFilter };
	value: ReadValue;
};

/**
 * A filter on one row, every constraint already bound to values. Each node is true or false,
 * never unknown. `{ all: [] }` is true and `{ any: [] }` is false.
 *
 * - `field`: a dimension's value compared by `op` (for a "ci" string, after case folding).
 * - `column`: a stored column compared by `op` as stored (tenant and row policy).
 * - `range`: the time column's instant is at or after `from` and before `to`.
 * - `exists`: some stored row the join reaches passes `where` (any row: `where` says which
 *   rows count). `{ not: { exists } }` is "none".
 */
export type ReadFilter =
	| { all: readonly ReadFilter[] }
	| { any: readonly ReadFilter[] }
	| { not: ReadFilter }
	| { field: ReadField; op: Op; values: readonly Primitive[] }
	| { column: Column; op: Op; values: readonly Primitive[] }
	| { range: { time: ReadTime; from: IsoInstant; to: IsoInstant } }
	| { exists: { join: ReadJoin; where: ReadFilter } };

/**
 * What a measure aggregates: a column, or an expression over the row; an exact number is
 * always `terms`, a sum of whole multiples of columns, each read as an exact value of its
 * stored form (`minor_units`: a whole number; `decimal`: decimal text at most at the scale),
 * no value when any term has none.
 */
export type ReadOperand =
	| { column: Column }
	| { expr: ReadExpr }
	| { terms: readonly { column: Column; coefficient: number }[] };

/**
 * One aggregate over a group's rows that pass `where`. A row's operand is no value when it is
 * null, not a finite number, or (for an exact number) not a value of its stored form.
 *
 * - `count`: rows; with `distinct`, distinct non-null values of that column; with `of`, rows
 *   whose operand has a value.
 * - `sum`, `min`, `max`: of the operands with a value; no value when none has one.
 * - `percentile`: continuous, by linear interpolation between the sorted values.
 */
export type ReadMeasure =
	| { kind: "count"; distinct?: Column; of?: ReadOperand; numeric?: Numeric; where?: ReadFilter }
	| { kind: "sum" | "min" | "max"; of: ReadOperand; numeric: Numeric; where?: ReadFilter }
	| { kind: "percentile"; of: ReadOperand; p: number; where?: ReadFilter };

/** A time bucket: each row's instant placed in its bucket of `grain` in the request's calendar. */
export type ReadBucket = { time: ReadTime; grain: Grain };

/**
 * What a source reads, as the model gives it: a table (with its schema), or else the model's
 * own sql for it; one of the two. A host that runs its own data layer may ignore both and read
 * by the source's name.
 */
export type ReadRelation =
	| { table: string; schema?: string; sql?: never }
	| { sql: string; table?: never; schema?: never };

/** The source a request reads: its name in the model, and its table or sql. */
export type ReadSource = ReadRelation & { name: SourceName };

/** A group key position or a measure, nulls last; ties fall to the next entry. */
export type ReadOrder = { by: { dimension: number } | { measure: number }; dir: "asc" | "desc" };

/**
 * The one request a custom source answers: the rows of `source` passing `where`, grouped by
 * the bucket (when given) and the dimensions, with each measure aggregated per group.
 *
 * The answer is one row per group that has at least one row, also without any grouping:
 * `[bucket?, ...dimensions, ...measures]`. A "ci" dimension groups by its case fold and
 * shows the least original value of its group (by code point). `order` and `limit` act on
 * the groups.
 */
export type GroupedRead = {
	source: ReadSource;
	/**
	 * The viewer's tenant, by the model's tenant keys: for routing to a tenant's own database
	 * or schema, or a check of the host's own. Already in `where`, which stays the rule.
	 */
	tenant: Readonly<Record<string, string>>;
	/**
	 * The request's zone, week start and fiscal year: a date column's day starts at midnight
	 * in its zone, and date parts and buckets are read in it.
	 */
	calendar: Calendar;
	where: ReadFilter;
	dimensions: readonly ReadField[];
	bucket?: ReadBucket;
	measures: readonly ReadMeasure[];
	/**
	 * Only the rows whose values of `fields` form (or, with `negate`, do not form) one of
	 * these tuples: compared null-safely, a "ci" field's value by its case fold.
	 */
	restrict?: {
		fields: readonly ReadField[];
		keys: readonly (readonly Primitive[])[];
		negate: boolean;
	};
	/** Groups in this order, keys compared by code point ("ci" by their fold), nulls last. */
	order?: readonly ReadOrder[];
	/** At most this many groups, after `order`. */
	limit?: number;
};

/**
 * The rows behind a tile: `columns` of the rows of `source` passing `where`, in `order`
 * (nulls last), then by `key` ascending (nulls last), at most `limit` of them. With `after`,
 * only the rows past that place in the same order: the first page has none, and each page
 * after it gives back the place of the last row of the page before.
 *
 * Each row is its cells of `columns`, then its place: its value of each `order` field, then of
 * each `key` column as stored. A time column or field is ordered by its instant and returned as
 * one (ISO text), or null; anything else as its value.
 */
export type RecordsRead = {
	source: ReadSource;
	/**
	 * The viewer's tenant, by the model's tenant keys: for routing to a tenant's own database
	 * or schema, or a check of the host's own. Already in `where`, which stays the rule.
	 */
	tenant: Readonly<Record<string, string>>;
	calendar: Calendar;
	where: ReadFilter;
	columns: readonly ReadField[];
	order: readonly { field: ReadField; dir: "asc" | "desc" }[];
	key: readonly Column[];
	limit: number;
	/**
	 * The place to start after: a row's value of each `order` field, then of each `key` column,
	 * as the host answered it for the last row of the page before.
	 */
	after?: readonly Primitive[];
};

/** What every call is told besides the request: abort it, and when it must be done by. */
/**
 * What a read is given besides its request: when to stop, and, on a read a request asked for,
 * the request and the host's resolved context (`DashOptions.context`).
 */
export type ReadContext<C = unknown> = {
	signal: AbortSignal;
	deadline: number;
	request?: Request;
	context?: C;
};

/**
 * A cell as a host returns it. Counts are integers (a number, digit text or `{ t: "int" }`);
 * an exact sum, min or max is decimal text (or `{ t: "decimal" }`) at most at its scale; a
 * float is a number; a bucket is its label; a dimension is its value. No value is null.
 */
export type HostCell = Cell | bigint;

/** The rows a host answers, each a list of cells. */
export type HostRows = readonly (readonly HostCell[])[];

/** A host's own data layer for the sources on one connection. */
export type CustomSource = {
	readonly kind: "custom";
	readonly answer: (request: GroupedRead, context: ReadContext) => Promise<HostRows>;
	readonly records?: (request: RecordsRead, context: ReadContext) => Promise<HostRows>;
};
