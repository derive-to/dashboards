import { type Reading, readValue, type StoredValue } from "../value/stored";
import type { Exact } from "./decimal";
import { parseExact, plainDecimal } from "./text";

// The one reader of stored exact values. Whole numbers and text do it exactly, so it needs no
// decimal library, and a source that only reads values brings none.

/**
 * The size every operand is below: lean/Kernel/Exact.lean proves sums of such operands stay
 * below 10^70, inside `EXACT_LIMIT`. A larger stored value is unread, in every engine.
 */
export const OPERAND_LIMIT: Exact = 10n ** 38n;

const unread = (why: string): Reading<Exact> => ({ unread: why });

/** A whole number of minor units: a `bigint`, a safe integer, or digit text past 2^53. */
function minorUnits(value: StoredValue): Reading<Exact> {
	if (typeof value === "bigint") return { value };
	if (typeof value === "number")
		return Number.isSafeInteger(value) ? { value: BigInt(value) } : unread("is not a whole number");
	if (typeof value === "string" && /^-?\d+$/u.test(value)) return { value: BigInt(value) };
	return unread("is not a whole number of minor units");
}

/** Decimal text, a number or a `bigint`, at most at the declared scale. */
function decimalUnits(value: StoredValue, scale: number): Reading<Exact> {
	if (typeof value === "bigint") return { value: value * 10n ** BigInt(scale) };
	if (typeof value !== "string" && typeof value !== "number") return unread(`is a ${typeof value}`);
	// A float's digits are written out by the one owner of that (1e-7 is "0.0000001").
	const text = typeof value === "number" ? plainDecimal(value) : value;
	if (text === undefined) return unread("is not a finite number");
	const units = parseExact(text, scale);
	return units === undefined
		? unread(`is not a number with at most ${scale} places`)
		: { value: units };
}

/** A value inside the operand bound the aggregate bound is proven for, else unread. */
const bounded = (read: Reading<Exact>): Reading<Exact> =>
	"value" in read &&
	read.value !== null &&
	(read.value < 0n ? -read.value : read.value) >= OPERAND_LIMIT
		? unread("is not below 10^38 minor units, the operand bound exact sums are proven for")
		: read;

/**
 * The one reader of a stored exact value, as minor units, for every source. `minor_units`
 * columns hold whole numbers (a number, a `bigint`, or digit text past 2^53); `decimal` columns
 * hold decimal text, a number or a `bigint`, at the declared scale. Either is below 10^38 minor
 * units (`OPERAND_LIMIT`). Anything else is unread, with its reason: never null unless stored null.
 */
export function readExact(
	value: StoredValue | undefined,
	stored: "decimal" | "minor_units",
	scale: number,
): Reading<Exact> {
	if (value === null || value === undefined) return { value: null };
	return bounded(stored === "minor_units" ? minorUnits(value) : decimalUnits(value, scale));
}

/** A stored exact value as minor units: null when stored null or unread. */
export const storedExact = (
	value: StoredValue | undefined,
	stored: "decimal" | "minor_units",
	scale: number,
): Exact | null => readValue(readExact(value, stored, scale));
