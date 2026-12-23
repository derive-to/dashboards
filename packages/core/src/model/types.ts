import type { Op, ViewerRef, WireFilter } from "../query/filter";
import type {
	Column,
	ConnectionId,
	DimensionName,
	IanaZone,
	JoinName,
	MeasureName,
	PolicyName,
	Primitive,
	SourceName,
	TenantKey,
} from "../types/primitives";
import type { Channel } from "../types/viewer";
import type { DimensionHints, Noun, RecordsHint } from "./hints";

/**
 * The semantic model: plain data, owned by the host as code. Tenancy and row access are part
 * of it, and both are opt-in: with tenant keys, no source can be queried outside its tenant.
 *
 * Every array is readonly so a model written as a literal keeps its exact ids for inference.
 */
export type Model = {
	version: 1;
	/**
	 * The tenant keys every principal must carry, for example `["org"]`. Leave it out for an
	 * app of one tenant: every source is then shared.
	 */
	tenant?: { keys: readonly TenantKey[] };
	policies?: Record<PolicyName, RowPolicy>;
	sources: Record<SourceName, SourceDef>;
	/** Reserved for shared dimensions across facts. Not part of the first release. */
	dimensions?: never;
};

/** How a source is tied to a tenant. Required once the model has tenant keys; else shared. */
export type TenantBinding =
	| { columns: Record<TenantKey, Column> }
	/** The row belongs to its parent's tenant, reached through a named join. */
	| { via: JoinName }
	/** Reference data with no tenant, such as a currency table. */
	| { shared: true };

/** Which rows a principal may read. Left out, every row (`"all"`). */
export type PolicyBinding =
	/** "all" for every row, or the name of a policy declared under `model.policies`. */
	| PolicyName
	| RowPolicy
	/** Visible only if the parent row is. A list is ANDed. */
	| { via: JoinName | readonly JoinName[] };

export type RowPolicy = { rules: readonly PolicyRule[] };

export type PolicyRule = {
	/** A server principal names the rule it runs under. */
	name?: string;
	when?: ViewerMatch;
	allow: "all" | "none" | PolicyFilter;
};

/**
 * Matching order: channel, then roles and attribute, then the first matching rule wins.
 * A rule with no channel is for "user" only. No matching rule means no rows.
 */
export type ViewerMatch = {
	channel?: Channel | readonly Channel[];
	/** Any one of these roles. */
	roles?: readonly string[];
	/** The viewer's value for `key` is any one of `in`. */
	attribute?: { key: string; in: readonly string[] };
};

/** A policy speaks about physical columns, so a policy column need not be a dimension. */
export type PolicyFilter =
	| { all: readonly PolicyFilter[] }
	| { any: readonly PolicyFilter[] }
	| { not: PolicyFilter }
	| { column: Column; op: Op; values: readonly Primitive[] }
	| { column: Column; op: Op; viewer: ViewerRef };

export type Relationship = "many_to_one" | "one_to_one" | "one_to_many";

export type JoinDef = {
	to: SourceName;
	/** Pairs of [local column, foreign column]. */
	on: readonly (readonly [local: Column, foreign: Column])[];
	relationship: Relationship;
	/** Needed only when the target's key is unproven: which row to take. */
	pick?: readonly (readonly [Column, "asc" | "desc"])[];
};

/**
 * What a source reads: a table or view (its own name when not given, with its schema), or the
 * host's own query in place of one. Never both.
 */
type SourceRelation =
	| {
			/** The table or view a source reads; the source's name when not given. */
			table?: string;
			/** The table's schema. */
			schema?: string;
			sql?: never;
	  }
	| {
			/**
			 * The host's own query, in place of a table: one SELECT (or WITH ... SELECT), no
			 * parameters. It is read as a subquery, and everything the source declares still
			 * applies on top of it: its tenant, policy, where, locks, filters, joins and members.
			 * Its key is taken as unproven, since a query holds no constraint.
			 */
			sql: string;
			table?: never;
			schema?: never;
	  };

export type SourceDef = SourceRelation & {
	/** The key of the physical connection in `options.sources`. */
	in: ConnectionId;
	/** A unique key of this relation. */
	key: readonly Column[];
	/** Set for a relation that cannot hold a constraint (a view, a foreign table). */
	unproven?: true;
	/** The default time dimension. */
	time?: DimensionName;
	tenant?: TenantBinding;
	policy?: PolicyBinding;
	/** Required when the policy is "all" and a joined source's policy is not. */
	acknowledgeOpenPolicy?: true;
	/** Always applied, for example `removed_at` is not set. Shown in the receipt. */
	where?: WireFilter;
	records?: RecordsHint;
	/** What a person calls the source ("Form answers"); its name in words when unset. */
	label?: string;
	/**
	 * What the source holds, in a sentence for whoever picks a number from it ("Cancel sessions
	 * that were shown an offer."). Listed with the source's label to every viewer who may read it.
	 */
	description?: string;
	noun?: Noun;
	joins?: Record<JoinName, JoinDef>;
	measures: Record<MeasureName, MeasureDef>;
	dimensions: Record<DimensionName, DimensionDef>;
	segments?: Record<string, WireFilter>;
	limits?: { maxWindowDays?: number };
	/** The parameters a query of this source may give (`ParamDefs`). */
	params?: ParamDefs;
	/**
	 * Drill-in: Breakdown's field order (`prefer`), or `false` never to drill into this source.
	 * `prefer` names no sensitive or hidden field by itself (`DRILL_PREFER_SENSITIVE`): a drill
	 * offers one to nobody.
	 */
	drill?: false | { prefer: readonly string[] };
};

/** Which way a measure's or a calc's change is for the better. */
export type Better = "higher" | "lower";

export type MemberMeta = {
	label?: string;
	description?: string;
	/**
	 * Other names a person may search for it by ("Total orders" for a count named "Orders"). A
	 * builder's search finds it by these as by its label; they are never shown.
	 */
	aliases?: readonly string[];
	/** Refused for everyone unless `access.sensitive` allows it. */
	sensitive?: boolean;
	hidden?: boolean;
	/** The parameters a query may give this member (`ParamDefs`). */
	params?: ParamDefs;
};

/** A parameter's type: what a query's value for it must be. */
type ParamType = "string" | "number" | "boolean";

/**
 * The parameters a member or a source takes, by name: values a query gives it beside its id,
 * such as a threshold or the key of a field kept per tenant. Only a host's own engine (a
 * provider) reads them; the built-in engine and a custom source refuse a query that gives any.
 */
export type ParamDefs = Readonly<Record<string, ParamType>>;

export type Unit = string;

/**
 * How an exact number is stored.
 * - `decimal`: decimal units in an exact column type (Postgres `numeric(p, s)`).
 * - `minor_units`: integers in units of 10^-scale, such as cents.
 */
export type Numeric = "float" | { scale: number; stored: "decimal" | "minor_units" };

/** What every measure over a column may add: rows it reads, a duration format, a partition. */
type OverColumn = {
	of: Column | Expr;
	where?: WireFilter;
	/**
	 * `duration`: the values are seconds, shown as "3.7 days", "2 h". A measure over an `elapsed`
	 * alone is a duration without saying so, read in the microseconds it counts. `percent`: the
	 * values are a share of one (0.52), shown as a percent ("52%"), as a ratio's are.
	 */
	format?: "duration" | "percent";
	/** Reserved for snapshot measures (the last value per partition). Refused by the model check until computed. */
	partitionBy?: DimensionName;
};

/** The thing a measure is a statistic of, and which statistic it is (`MeasureDef.quantity`). */
export type Quantity = { label: string; statistic: string };

/** One aggregate per measure, so each has one result type and one merge rule. */
export type MeasureDef = MemberMeta & {
	/** How partial results combine. `none` means they cannot be combined. */
	merge: "sum" | "min" | "max" | "none";
	/**
	 * Which way a change of it is for the better: more revenue is better, more churn is worse.
	 * A change is coloured only where this is said; the library never guesses it. A ratio's is
	 * its own, never its numerator's.
	 */
	better?: Better;
	/**
	 * How many places after the point its values are written with, where the library's own rule
	 * (a whole percent from 10% up) is not the host's. An entry's own `places` is over it.
	 */
	places?: number;
	/**
	 * `false` when the host cannot read this measure's rows beside it (a figure summed from
	 * rollups with no rows behind it): a tile of it offers no Rows and no drill.
	 */
	drill?: false;
	/**
	 * What this measure is a statistic of, where the model has several statistics of one thing
	 * ("First response time" as an Average, a Median, a P90): `label` names the thing, the same
	 * on each, and `statistic` this one ("Median"). A builder lists the thing once, and offers
	 * its statistics as one choice.
	 */
	quantity?: Quantity;
} & (
		| { kind: "count"; distinct?: Column; where?: WireFilter }
		| ({ kind: "sum" | "min" | "max"; numeric: Numeric; unit?: Unit } & OverColumn)
		| ({ kind: "avg"; numeric: Numeric; unit?: Unit } & OverColumn)
		| ({ kind: "percentile"; p: 50 | 75 | 90 | 95 | 99; unit?: Unit } & OverColumn)
		| {
				kind: "ratio";
				numerator: MeasureName;
				denominator: MeasureName;
				format?: "percent" | "number";
		  }
	);

/** How a time column is stored. The engine never guesses. */
export type TimeStorage =
	| "timestamptz"
	| "date"
	| "epoch_ms"
	| "epoch_s"
	| {
			timestamp: {
				zone: IanaZone;
				ambiguous: "earlier" | "later" | "exclude";
				nonexistent: "shift_forward" | "exclude";
			};
	  }
	| { iso_utc_fixed: { constraint: string; fractionDigits: number } }
	| "text_parseable";

export type DimensionDef = MemberMeta &
	DimensionHints &
	(
		| {
				kind: "string";
				column: Column;
				values?: readonly string[] | "lookup";
				/**
				 * Every one of its `values` keeps its place on a grid, with a row or without: the hours
				 * of a day, the days of a week, the stages of a process.
				 */
				everyValue?: true;
				search?: boolean;
				collation: "binary" | "ci";
				/**
				 * Another string dimension of this source that names each value: rows group and filter
				 * by this one (an id), and answers and value lists show it as that one's value (a
				 * name), so two rows with one name never merge.
				 */
				shownAs?: DimensionName;
		  }
		| { kind: "number" | "boolean"; column: Column }
		| { kind: "time"; column: Column; storage: TimeStorage }
		/** Shorthand for the joined source's label column. */
		| { kind: "ref"; join: JoinName; label: Column }
		| { kind: "bucket"; of: Column; edges: readonly number[]; labels: readonly string[] }
		| { kind: "expr"; expr: Expr; type: "string" | "number" | "boolean" }
	);

/**
 * `round` is to the nearest whole number, a half toward +∞ (JavaScript's `Math.round`): it is
 * `floor(x)`, or `ceil(x)` when `x - floor(x) >= 0.5`, a difference that is exact in a double.
 * Every engine writes it so; `floor(x + 0.5)` is not it, as that sum is itself rounded.
 */
export const EXPR_FUNCTIONS = ["coalesce", "abs", "round", "length", "lower_fold"] as const;
export type ExprFunction = (typeof EXPR_FUNCTIONS)[number];

export type DatePart = "year" | "quarter" | "month" | "week" | "day" | "hour" | "dow";

/**
 * A small expression tree. There is no SQL text in a model: no FROM, no sub-select.
 * `elapsed` is the whole microseconds between two time dimensions of the same source.
 */
export type Expr =
	| { col: Column }
	| { lit: Primitive }
	| { op: "+" | "-" | "*"; args: readonly [Expr, Expr] }
	| { fn: ExprFunction; args: readonly Expr[] }
	| { case: readonly { when: ExprCondition; then: Expr }[]; else?: Expr }
	| { datePart: DatePart; of: DimensionName }
	| { elapsed: { start: DimensionName; end: DimensionName } };

export type ExprCondition = { left: Expr; op: Op; values: readonly Primitive[] };
