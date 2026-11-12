import type { DatePart, Expr, ExprCondition, ExprFunction } from "../model/types";
import { civilFromDays, weekday } from "../time/civil";
import { MICROS_PER_DAY } from "../time/instant";
import type { Primitive } from "../types/primitives";
import { fold } from "../value/casefold";
import { type OracleInput, type SourceRow, sourceOf } from "./data";
import { evaluateLeaf } from "./filter";
import { timeValue } from "./time-value";

type Ctx = { input: OracleInput; row: SourceRow };

function num(value: Primitive): number | null {
	return typeof value === "number" ? value : null;
}

function arithmetic(op: "+" | "-" | "*", a: Primitive, b: Primitive): Primitive {
	const [x, y] = [num(a), num(b)];
	if (x === null || y === null) return null;
	return op === "+" ? x + y : op === "-" ? x - y : x * y;
}

const ofNumber = (f: (n: number) => number) => (args: readonly Primitive[]) => {
	const [first = null] = args;
	return typeof first === "number" ? f(first) : null;
};
const ofText = (f: (t: string) => Primitive) => (args: readonly Primitive[]) => {
	const [first = null] = args;
	return typeof first === "string" ? f(first) : null;
};

const FUNCTIONS: Record<ExprFunction, (args: readonly Primitive[]) => Primitive> = {
	coalesce: (args) => args.find((arg) => arg !== null) ?? null,
	abs: ofNumber(Math.abs),
	round: ofNumber(Math.round),
	length: ofText((text) => Array.from(text).length),
	lower_fold: ofText(fold),
};

function instantOf(ctx: Ctx, dimension: string): number | null {
	const dim = sourceOf(ctx.input.model, ctx.row.source).dimensions[dimension];
	if (dim?.kind !== "time") return null;
	return timeValue(dim.storage, ctx.row.data[dim.column] ?? null);
}

function datePart(part: DatePart, micros: number): number {
	const days = Math.floor(micros / MICROS_PER_DAY);
	const civil = civilFromDays(days);
	const parts: Record<DatePart, number> = {
		year: civil.year,
		quarter: Math.ceil(civil.month / 3),
		month: civil.month,
		week: Math.floor((days - weekday(days) + 3) / 7),
		day: civil.day,
		hour: Math.floor((micros - days * MICROS_PER_DAY) / 3_600_000_000),
		dow: weekday(days),
	};
	return parts[part];
}

function condition(ctx: Ctx, test: ExprCondition): boolean {
	return evaluateLeaf(evalExpr(ctx, test.left), test.op, test.values);
}

function caseValue(ctx: Ctx, expr: Extract<Expr, { case: unknown }>): Primitive {
	const branch = expr.case.find((c) => condition(ctx, c.when));
	if (branch !== undefined) return evalExpr(ctx, branch.then);
	return expr.else === undefined ? null : evalExpr(ctx, expr.else);
}

function timeExpr(
	ctx: Ctx,
	expr: Extract<Expr, { datePart: unknown } | { elapsed: unknown }>,
): Primitive {
	if ("datePart" in expr) {
		const micros = instantOf(ctx, expr.of);
		return micros === null ? null : datePart(expr.datePart, micros);
	}
	const start = instantOf(ctx, expr.elapsed.start);
	const end = instantOf(ctx, expr.elapsed.end);
	return start === null || end === null ? null : end - start;
}

/** The value of a model expression on one row. Null in, null out, as in SQL. */
export function evalExpr(ctx: Ctx, expr: Expr): Primitive {
	if ("col" in expr) return ctx.row.data[expr.col] ?? null;
	if ("lit" in expr) return expr.lit;
	if ("op" in expr) {
		return arithmetic(expr.op, evalExpr(ctx, expr.args[0]), evalExpr(ctx, expr.args[1]));
	}
	if ("fn" in expr) return FUNCTIONS[expr.fn](expr.args.map((arg) => evalExpr(ctx, arg)));
	if ("case" in expr) return caseValue(ctx, expr);
	return timeExpr(ctx, expr);
}
