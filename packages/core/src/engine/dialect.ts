import type { DatePart } from "../model/types";
import type { Calendar, Grain } from "../query/types";
import type { NaiveRule } from "../time/zone";
import type { Sql } from "../types/source";
import type { Fragment } from "./sql";

/** The SQL types the engine casts to. */
export type SqlType =
	| "text"
	| "float"
	| "boolean"
	| "numeric"
	| "bigint"
	| "date"
	| "timestamp"
	| "timestamptz";

/**
 * SQL operations whose semantics vary by engine. Time values are whole
 * microseconds since the epoch; a value that does not fit its storage's grammar is null.
 */
export interface Dialect {
	readonly id: "postgres" | "sqlite" | "duckdb";
	/** Supports GROUPING SETS and GROUPING() for one-statement top groups, Other and the total. */
	readonly groupingSets?: true;
	/** Integer quotient for engines where / produces a floating point value. */
	readonly integerDivision?: "//";
	/** Equality of physical join columns, preserving text identity across column collations. */
	joinEqual?(left: Fragment, right: Fragment): Fragment;
	/** Round epoch seconds or milliseconds to whole microseconds. */
	epochMicros?(column: Fragment, places: 3 | 6): Fragment;
	/** Exact minor units and integer scaling on engines without arbitrary precision NUMERIC. */
	minorUnits?(
		this: void,
		column: Fragment,
		numeric: { stored: "minor_units" | "decimal"; scale: number },
	): Fragment;
	/** Preserve the native type and binary text identity of a column, or its saved cursor value. */
	physicalKey?(this: void, column: Fragment, cursor?: Fragment): Fragment;
	scaleUnits?(units: Fragment, coefficient: number): Fragment;
	compile(fragment: Fragment): Sql;
	cast(value: Fragment, type: SqlType): Fragment;
	/** Unicode simple case folding, from core's table. */
	fold(text: Fragment): Fragment;
	/** Folds only these code points (from `foldingOnto`), as text compared by code point. */
	foldOnto(text: Fragment, pairs: readonly (readonly [number, number])[]): Fragment;
	/** Text compared and ordered by code point, whatever the column's collation. */
	binary(text: Fragment): Fragment;
	/**
	 * `test`, as a recheck of a test beside it that an index answers and that holds wherever
	 * `test` does: written so the planner does not count it as a filter of its own, which would
	 * multiply the estimate of the rows that pass by its selectivity a second time.
	 */
	recheck(test: Fragment): Fragment;
	/** Text equal by code point, written so an index on `text` can answer it. */
	equals(text: Fragment, value: Fragment): Fragment;
	/**
	 * A column of any type whose text form is `value`, code point for code point, written so an
	 * index on the column answers it: the value is compared in the column's own type too.
	 */
	textIs(column: Fragment, value: string): Fragment;
	/** Literal substring and prefix tests: no wildcard in `part` has meaning. */
	contains(text: Fragment, part: Fragment): Fragment;
	startsWith(text: Fragment, part: Fragment): Fragment;
	/** Text time in the one grammar, with its offset. */
	textMicros(text: Fragment): Fragment;
	/** A naive wall-clock time in its column's zone, by the column's rules. */
	naiveMicros(text: Fragment, rule: NaiveRule): Fragment;
	/** A native timestamp column when the dialect can resolve it without its text form. */
	timestampMicros?(this: void, column: Fragment, rule: NaiveRule): Fragment;
	timestamptzMicros(value: Fragment): Fragment;
	/** The first instant of a `date` value's day in a zone. */
	dateMicros(value: Fragment, zone: string): Fragment;
	/** Days since 1970-01-01 of a `date` value. */
	dateEpochDay(value: Fragment): Fragment;
	/** The epoch day a day-or-longer bucket starts on, from the epoch day of a local date. */
	bucketDay(epochDay: Fragment, grain: Exclude<Grain, "hour">, calendar: Calendar): Fragment;
	datePart(micros: Fragment, part: DatePart, zone: string): Fragment;
	percentile(value: Fragment, p: number): Fragment;
	/** True when an exact column holds a value that is not a finite number (Postgres NaN). */
	notFinite(value: Fragment): Fragment;
}
