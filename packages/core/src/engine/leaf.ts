import { EngineError } from "../error/refusal";
import { alignedUnits } from "../exact/aligned";
import { cellDigits } from "../exact/text";
import { NEGATION_OF, type NegativeOp, type Op, type PositiveOp } from "../query/filter";
import type { Primitive } from "../types/primitives";
import { fold, foldingOnto } from "../value/casefold";
import { wholeNumber } from "../value/stored";
import type { Build } from "./build";
import type { SqlType } from "./dialect";
import { type Native, readsAs } from "./native";
import { type Fragment, join, sql } from "./sql";

export type ValueType = "string" | "number" | "boolean" | "decimal";
type Operand = {
	sql: Fragment;
	type: ValueType;
	collation: "binary" | "ci";
	native?: Native;
	/** A number column as stored, which `sql` casts to a double. */
	stored?: Fragment;
};

export const SQL_TYPE: Record<ValueType, SqlType> = {
	string: "text",
	number: "float",
	decimal: "numeric",
	boolean: "boolean",
};

/** A value of another type than the member never matches, as in the oracle. */
const fits = (value: Primitive, type: ValueType): boolean =>
	value !== null && typeof value === (type === "decimal" ? "string" : type);

function decimalLiteral(value: Primitive): string {
	const digits = cellDigits(value);
	if (digits === undefined || (Number.isInteger(value) && !Number.isSafeInteger(value)))
		throw new EngineError(
			"QUERY_INVALID",
			"Use a safe number or pass the exact decimal digits as text.",
		);
	return digits;
}

function orderedBounds(digits: readonly string[]) {
	const [low, high] = alignedUnits(digits)?.units ?? [];
	return digits.length === 2 && low !== undefined && high !== undefined && low <= high;
}

function decimalValues(op: PositiveOp, values: readonly Primitive[]) {
	if (op === "contains" || op === "startsWith")
		throw new EngineError("QUERY_INVALID", "A decimal dimension cannot use a text operator.");
	const digits = values.map((value) => decimalLiteral(value));
	if (op === "in") return digits;
	if (op === "between") {
		if (!orderedBounds(digits))
			throw new EngineError("QUERY_INVALID", "Use two ordered bounds for a decimal dimension.");
	} else if (digits.length !== 1)
		throw new EngineError("QUERY_INVALID", "Use one value for this decimal comparison.");
	return digits;
}

const ci = (operand: Operand) => operand.type === "string" && operand.collation === "ci";

/** A literal, folded here for a member that compares without case, so SQL never folds it. */
function param(b: Build, value: Primitive, operand: Operand): Fragment {
	const key = ci(operand) && typeof value === "string" ? fold(value) : value;
	if (operand.type === "decimal") {
		const integer = wholeNumber(key);
		if (integer !== undefined && BigInt.asIntN(64, integer) === integer)
			return b.dialect.cast(sql`${key}`, "bigint");
	}
	return b.dialect.cast(sql`${key}`, SQL_TYPE[operand.type]);
}

/** Tests that compare position by position against the literals. */
const POSITIONAL: Readonly<Partial<Record<Op, true>>> = {
	equals: true,
	in: true,
	contains: true,
	startsWith: true,
};

/** The column side of a test, and whether it is the column itself (so an index can answer it). */
type Side = { v: Fragment; plain: boolean };

/**
 * Without case, a positional test folds only the code points that fold onto its literals'
 * (`foldingOnto`), none at all for caseless literals; an ordering test folds the whole value.
 */
function columnSide(b: Build, operand: Operand, op: Op, values: readonly Primitive[]): Side {
	if (!ci(operand)) return { v: operand.sql, plain: true };
	if (POSITIONAL[op] !== true) return { v: b.dialect.fold(operand.sql), plain: false };
	const targets = values.flatMap((value) => (typeof value === "string" ? [fold(value)] : []));
	const pairs = foldingOnto(targets.join(""));
	if (pairs.length === 0) return { v: operand.sql, plain: true };
	return { v: b.dialect.foldOnto(operand.sql, pairs), plain: false };
}

type Test = (v: Fragment, x: Fragment, value?: Primitive) => Fragment;
type Ctx = {
	b: Build;
	operand: Operand;
	side: Side;
	values: readonly Primitive[];
	broad: boolean;
};

/** Every part, as one test. */
const all = (parts: readonly Fragment[]): Fragment =>
	parts.length === 1 ? (parts[0] ?? sql`TRUE`) : sql`(${join(parts, sql` AND `)})`;

/**
 * A bound on a number column as stored, for an integer literal `v` below 2^53 in size. Its
 * cast to a double rounds to nearest and keeps order, and `v - 1` and `v + 1` are doubles,
 * so the double test implies the column is above `v - 1` when it holds it is at least `v`
 * (`over`), and below `v + 1` when it holds it is at most `v` (`under`). Beside the double
 * test the bound changes no answer, whatever the column's type (integer, numeric or float); and
 * against a bigint, an index on the column answers it, where the cast hides the column.
 */
function bound(c: Ctx, value: Primitive | undefined, side: "over" | "under"): Fragment[] {
	const column = c.operand.stored;
	if (column === undefined || typeof value !== "number") return [];
	const edge = side === "over" ? value - 1 : value + 1;
	if (!Number.isSafeInteger(value) || !Number.isSafeInteger(edge)) return [];
	const literal = c.b.dialect.cast(sql`${edge}`, "bigint");
	return [side === "over" ? sql`${column} > ${literal}` : sql`${column} < ${literal}`];
}

/**
 * `test` beside the bounds an index answers: there it only rechecks them, so it is written so
 * the planner estimates the rows from the bounds alone.
 */
const beside = (c: Ctx, near: readonly Fragment[], test: Fragment): Fragment =>
	near.length === 0 ? test : all([...near, c.b.dialect.recheck(test)]);

function eq(c: Ctx, x: Fragment, y: Fragment, value?: Primitive): Fragment {
	if (c.operand.type !== "string")
		return beside(c, [...bound(c, value, "over"), ...bound(c, value, "under")], sql`${x} = ${y}`);
	if (!c.side.plain) {
		const part = sql`${c.b.dialect.binary(x)} = ${y}`;
		if (value === undefined || c.broad) return part;
		// Folding only onto the literal's code points decides equality as the whole fold does
		// (the casefold law), so the whole fold equal to the literal's adds no condition; it is
		// the one expression an index can hold: `derive_dashboards_fold(column)`. A broad test
		// (most rows pass) is never answered by an index, and folding every row it keeps is
		// most of its time, so it leaves the whole fold out.
		return sql`(${part} AND ${c.b.dialect.fold(c.operand.sql)} = ${param(c.b, value, c.operand)})`;
	}
	const native = c.operand.native;
	if (native === undefined || typeof value !== "string" || !readsAs(native.type, value))
		return c.b.dialect.equals(x, y);
	// The same test of the column in its own type, which an index on it answers (`native.ts`);
	// the text form's equality by code point rechecks it.
	const own = sql`${native.column} = ${c.b.dialect.cast(sql`${value}`, native.type)}`;
	return beside(c, [own], sql`${c.b.dialect.binary(x)} = ${y}`);
}
const lt = (c: Ctx, x: Fragment, y: Fragment) =>
	c.operand.type === "string"
		? sql`${c.b.dialect.binary(x)} < ${c.b.dialect.binary(y)}`
		: sql`${x} < ${y}`;

/** The test against operand `i`; a missing operand or one of another type is no match. */
function at(ctx: Ctx, i: number, test: Test): Fragment {
	const value = ctx.values[i];
	if (value === undefined || !fits(value, ctx.operand.type)) return sql`FALSE`;
	return test(ctx.side.v, param(ctx.b, value, ctx.operand), value);
}

const isEq =
	(c: Ctx): Test =>
	(x, y, value) =>
		eq(c, x, y, value);
const isLt =
	(c: Ctx): Test =>
	(x, y, value) =>
		beside(c, bound(c, value, "under"), lt(c, x, y));
const isGt =
	(c: Ctx): Test =>
	(x, y, value) =>
		beside(c, bound(c, value, "over"), lt(c, y, x));
/** Text orders by code point, so it is less or equal by code point; any other type, plainly. */
const atLeast =
	(c: Ctx): Test =>
	(x, y, value) =>
		c.operand.type === "string"
			? sql`(${lt(c, y, x)} OR ${eq(c, x, y)})`
			: beside(c, bound(c, value, "over"), sql`${x} >= ${y}`);
const atMost =
	(c: Ctx): Test =>
	(x, y, value) =>
		c.operand.type === "string"
			? sql`(${lt(c, x, y)} OR ${eq(c, x, y)})`
			: beside(c, bound(c, value, "under"), sql`${x} <= ${y}`);
/** A substring test, by code point whatever the column's collation; no index answers one. */
const onText =
	(c: Ctx, test: Test): Test =>
	(x, y) =>
		c.operand.type === "string" ? test(c.b.dialect.binary(x), y) : sql`FALSE`;

/** Every positive operator, defined once, as in the oracle's logic table. */
const POSITIVE: Record<PositiveOp, (c: Ctx) => Fragment> = {
	equals: (c) => at(c, 0, isEq(c)),
	in: (c) => {
		const hits = c.values.flatMap((_v, i) =>
			fits(c.values[i] ?? null, c.operand.type) ? [at(c, i, isEq(c))] : [],
		);
		return hits.length === 0 ? sql`FALSE` : sql`(${join(hits, sql` OR `)})`;
	},
	contains: (c) =>
		at(
			c,
			0,
			onText(c, (x, y) => c.b.dialect.contains(x, y)),
		),
	startsWith: (c) =>
		at(
			c,
			0,
			onText(c, (x, y) => c.b.dialect.startsWith(x, y)),
		),
	gt: (c) => at(c, 0, isGt(c)),
	gte: (c) => at(c, 0, atLeast(c)),
	lt: (c) => at(c, 0, isLt(c)),
	lte: (c) => at(c, 0, atMost(c)),
	between: (c) => sql`(${at(c, 0, atLeast(c))} AND ${at(c, 1, atMost(c))})`,
};

const isNegative = (op: Op): op is NegativeOp => op in NEGATION_OF;

/**
 * One filter leaf, two-valued like the oracle's truth table: `set` and `notSet` are the only
 * tests that see null; a positive operator on null is false; a negative one is NOT of its positive.
 * Past `IS NOT NULL`, every test compares two values that are not null (a literal that is null
 * or of another type is FALSE before any SQL), so it is never unknown; it stands bare, where
 * an index on the column can answer it.
 */
export function leafSql(
	b: Build,
	operand: Operand,
	leaf: { op: Op; values: readonly Primitive[]; broad?: true },
): Fragment {
	const { op, values } = leaf;
	if (op === "set") return sql`(${operand.sql} IS NOT NULL)`;
	if (op === "notSet") return sql`(${operand.sql} IS NULL)`;
	if (isNegative(op)) return sql`NOT ${leafSql(b, operand, { ...leaf, op: NEGATION_OF[op] })}`;
	const literals = operand.type === "decimal" ? decimalValues(op, values) : values;
	const side = columnSide(b, operand, op, literals);
	const test = POSITIVE[op]({ b, operand, side, values: literals, broad: leaf.broad === true });
	return sql`(${operand.sql} IS NOT NULL AND ${test})`;
}

/** The JS type of a list of literal values, for a leaf on a column with no declared type. */
export function typeOfValues(values: readonly Primitive[]): ValueType {
	const first = values.find((v) => v !== null);
	return typeof first === "number" ? "number" : typeof first === "boolean" ? "boolean" : "string";
}
