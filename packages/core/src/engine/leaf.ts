import { NEGATION_OF, type NegativeOp, type Op, type PositiveOp } from "../query/filter";
import type { Primitive } from "../types/primitives";
import type { Build } from "./build";
import type { SqlType } from "./dialect";
import { type Fragment, join, sql } from "./sql";

export type ValueType = "string" | "number" | "boolean";
type Operand = { sql: Fragment; type: ValueType; collation: "binary" | "ci" };

const SQL_TYPE: Record<ValueType, SqlType> = {
	string: "text",
	number: "float",
	boolean: "boolean",
};

/** A value of another type than the member never matches, as in the oracle. */
const fits = (value: Primitive, type: ValueType): boolean =>
	value !== null && typeof value === type;

function key(b: Build, value: Fragment, operand: Operand): Fragment {
	return operand.type === "string" && operand.collation === "ci" ? b.dialect.fold(value) : value;
}

function param(b: Build, value: Primitive, operand: Operand): Fragment {
	return key(b, b.dialect.cast(sql`${value}`, SQL_TYPE[operand.type]), operand);
}

const eq = (b: Build, x: Fragment, y: Fragment, type: ValueType) =>
	type === "string" ? sql`${b.dialect.binary(x)} = ${y}` : sql`${x} = ${y}`;
const lt = (b: Build, x: Fragment, y: Fragment, type: ValueType) =>
	type === "string" ? sql`${b.dialect.binary(x)} < ${b.dialect.binary(y)}` : sql`${x} < ${y}`;

type Test = (v: Fragment, x: Fragment) => Fragment;
type Ctx = { b: Build; operand: Operand; v: Fragment; values: readonly Primitive[] };

/** The test against operand `i`; a missing operand or one of another type is no match. */
function at(ctx: Ctx, i: number, test: Test): Fragment {
	const value = ctx.values[i];
	if (value === undefined || !fits(value, ctx.operand.type)) return sql`FALSE`;
	return test(ctx.v, param(ctx.b, value, ctx.operand));
}

const isEq =
	(c: Ctx): Test =>
	(x, y) =>
		eq(c.b, x, y, c.operand.type);
const isLt =
	(c: Ctx): Test =>
	(x, y) =>
		lt(c.b, x, y, c.operand.type);
const isGt =
	(c: Ctx): Test =>
	(x, y) =>
		lt(c.b, y, x, c.operand.type);
const atLeast =
	(c: Ctx): Test =>
	(x, y) =>
		sql`(${isGt(c)(x, y)} OR ${isEq(c)(x, y)})`;
const atMost =
	(c: Ctx): Test =>
	(x, y) =>
		sql`(${isLt(c)(x, y)} OR ${isEq(c)(x, y)})`;
const onText =
	(c: Ctx, test: Test): Test =>
	(x, y) =>
		c.operand.type === "string" ? test(x, y) : sql`FALSE`;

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
 */
export function leafSql(
	b: Build,
	operand: Operand,
	op: Op,
	values: readonly Primitive[],
): Fragment {
	if (op === "set") return sql`(${operand.sql} IS NOT NULL)`;
	if (op === "notSet") return sql`(${operand.sql} IS NULL)`;
	if (isNegative(op)) return sql`NOT ${leafSql(b, operand, NEGATION_OF[op], values)}`;
	const test = POSITIVE[op]({ b, operand, v: key(b, operand.sql, operand), values });
	return sql`(${operand.sql} IS NOT NULL AND COALESCE(${test}, FALSE))`;
}

/** The JS type of a list of literal values, for a leaf on a column with no declared type. */
export function typeOfValues(values: readonly Primitive[]): ValueType {
	const first = values.find((v) => v !== null);
	return typeof first === "number" ? "number" : typeof first === "boolean" ? "boolean" : "string";
}
