import type { Column, Primitive, SourceName } from "../types/primitives";

/**
 * A value as a source's column holds it: what a driver or a host's own rows give. Beside the
 * plain values, a `bigint` (node-postgres and most drivers give `int8` so) and a `Date` (a
 * `timestamptz` read by node-postgres).
 */
export type StoredValue = Primitive | bigint | Date;

export const INTEGER_TEXT = /^-?\d+$/u;

/**
 * A whole number as a driver or a host gives one: a `bigint`, a safe integer, or its digits as
 * text (node-postgres's `int8`, past 2^53). Undefined for anything else, never rounded. The one
 * reader of a whole number from outside: counts, minor units, microseconds and epochs.
 */
export function wholeNumber(value: unknown): bigint | undefined {
	if (typeof value === "bigint") return value;
	if (typeof value === "number") return Number.isSafeInteger(value) ? BigInt(value) : undefined;
	return typeof value === "string" && INTEGER_TEXT.test(value) ? BigInt(value) : undefined;
}

/**
 * A stored value read by its column's declared storage: its value (null for a stored null), or
 * the reason it is not a value of that storage. A value that does not read is never guessed and
 * never silently null: the answer reads it as no value, counts it (`Unread`) and keeps its row.
 */
export type Reading<T> = { readonly value: T | null } | { readonly unread: string };

/** The value a reading gives the rows it places: null for a stored null and for an unread one. */
export const readValue = <T>(reading: Reading<T>): T | null =>
	"value" in reading ? reading.value : null;

/** Whether a stored value is there but does not read as a value of its column's storage. */
export const isUnread = <T>(reading: Reading<T>): boolean => "unread" in reading;

/**
 * Values of one column the answer's rows hold that do not read as that column's storage: read
 * as no value, counted here, and named in its warnings. `column` is the stored column.
 */
export type Unread = {
	readonly source: SourceName;
	readonly column: Column;
	readonly count: number;
};

/**
 * A stored value as a plain value, for a column read as it is (a dimension, a filter): a
 * `bigint` as its digits, a `Date` as its text (an invalid one too, so it is counted unread, never null) and a NaN as
 * `"NaN"`, the forms a SQL source gives them (a NaN in a decimal column is refused, as in Postgres).
 */
export function plainStored(value: StoredValue | undefined): Primitive {
	if (value === undefined) return null;
	if (typeof value === "bigint") return value.toString();
	if (typeof value === "number" && Number.isNaN(value)) return "NaN";
	if (value instanceof Date)
		return Number.isNaN(value.getTime()) ? "Invalid Date" : value.toISOString();
	return value;
}
