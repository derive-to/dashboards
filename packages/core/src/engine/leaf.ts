import { NEGATION_OF, type NegativeOp, type Op, type PositiveOp } from "../query/filter";
import type { Primitive } from "../types/primitives";
import { fold, foldingOnto } from "../value/casefold";
import type { Build } from "./build";
import type { SqlType } from "./dialect";
import { type Native, readsAs } from "./native";
import { type Fragment, join, sql } from "./sql";

export type ValueType = "string" | "number" | "boolean";
type Operand = { sql: Fragment; type: ValueType; collation: "binary" | "ci"; native?: Native };

const SQL_TYPE: Record<ValueType, SqlType> = {
	string: "text",
	number: "float",
	boolean: "boolean",
};

/** A value of another type than the member never matches, as in the oracle. */
const fits = (value: Primitive, type: ValueType): boolean =>
	value !== null && typeof value === type;

const ci = (operand: Operand) => operand.type === "string" && operand.collation === "ci";

/** A literal, folded here for a member that compares without case, so SQL never folds it. */
function param(b: Build, value: Primitive, operand: Operand): Fragment {
	const key = ci(operand) && typeof value === "string" ? fold(value) : value;
	return b.dialect.cast(sql`${key}`, SQL_TYPE[operand.type]);
}

/** Tests that compare position by position against the literals. */
const POSITIONAL: ReadonlySet<Op> = new Set<Op>(["equals", "in", "contains", "startsWith"]);

/** The column side of a test, and whether it is the column itself (so an index can answer it). */
type Side = { v: Fragment; plain: boolean };

/**
 * Without case, a positional test folds only the code points that fold onto its literals'
 * (`foldingOnto`), none at all for caseless literals; an ordering test folds the whole value.
 */
function columnSide(b: Build, operand: Operand, op: Op, values: readonly Primitive[]): Side {
	if (!ci(operand)) return { v: operand.sql, plain: true };
	if (!POSITIONAL.has(op)) return { v: b.dialect.fold(operand.sql), plain: false };
	const targets = values.flatMap((value) => (typeof value === "string" ? [fold(value)] : []));
	const pairs = foldingOnto(targets.join(""));
	if (pairs.length === 0) return { v: operand.sql, plain: true };
	return { v: b.dialect.foldOnto(operand.sql, pairs), plain: false };
}

type Test = (v: Fragment, x: Fragment, value?: Primitive) => Fragment;
type Ctx = { b: Build; operand: Operand; side: Side; values: readonly Primitive[] };

function eq(c: Ctx, x: Fragment, y: Fragment, value?: Primitive): Fragment {
	if (c.operand.type !== "string") return sql`${x} = ${y}`;
	if (!c.side.plain) {
		const part = sql`${c.b.dialect.binary(x)} = ${y}`;
		if (value === undefined) return part;
		// Folding only onto the literal's code points decides equality as the whole fold does
		// (the casefold law), so the whole fold equal to the literal's adds no condition; it is
		// the one expression an index can hold: `derive_dashboards_fold(column)`.
		return sql`(${part} AND ${c.b.dialect.fold(c.operand.sql)} = ${param(c.b, value, c.operand)})`;
	}
	const text = c.b.dialect.equals(x, y);
	const native = c.operand.native;
	if (native === undefined || typeof value !== "string" || !readsAs(native.type, value))
		return text;
	// The same test of the column in its own type, which an index on it answers (`native.ts`).
	return sql`(${native.column} = ${c.b.dialect.cast(sql`${value}`, native.type)} AND ${text})`;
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
	(x, y) =>
		lt(c, x, y);
const isGt =
	(c: Ctx): Test =>
	(x, y) =>
		lt(c, y, x);
const atLeast =
	(c: Ctx): Test =>
	(x, y) =>
		sql`(${isGt(c)(x, y)} OR ${isEq(c)(x, y)})`;
const atMost =
	(c: Ctx): Test =>
	(x, y) =>
		sql`(${isLt(c)(x, y)} OR ${isEq(c)(x, y)})`;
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
	op: Op,
	values: readonly Primitive[],
): Fragment {
	if (op === "set") return sql`(${operand.sql} IS NOT NULL)`;
	if (op === "notSet") return sql`(${operand.sql} IS NULL)`;
	if (isNegative(op)) return sql`NOT ${leafSql(b, operand, NEGATION_OF[op], values)}`;
	const side = columnSide(b, operand, op, values);
	const test = POSITIVE[op]({ b, operand, side, values });
	return sql`(${operand.sql} IS NOT NULL AND ${test})`;
}

/** The JS type of a list of literal values, for a leaf on a column with no declared type. */
export function typeOfValues(values: readonly Primitive[]): ValueType {
	const first = values.find((v) => v !== null);
	return typeof first === "number" ? "number" : typeof first === "boolean" ? "boolean" : "string";
}
