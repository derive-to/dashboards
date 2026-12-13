import { EngineError } from "../error/refusal";
import { resolveDimension } from "../model/member";
import type { DimensionDef, Expr, ExprFunction, Model, TimeStorage } from "../model/types";
import type { SourceName } from "../types/primitives";
import { sourceDef } from "./access";
import type { Build, Scope } from "./build";
import { leafSql, typeOfValues, type ValueType } from "./leaf";
import type { Native } from "./native";
import { type Fragment, ident, join, keyword, sql } from "./sql";

/**
 * A member's value on a row, with what it needs to be compared: its type and collation, and
 * for a time column of a type of its own, the column itself.
 */
export type MemberSql = {
	sql: Fragment;
	type: ValueType;
	collation: "binary" | "ci";
	native?: Native;
	/** A number column as stored, which `sql` casts to a double. */
	stored?: Fragment;
};

export function timestampRule(storage: TimeStorage) {
	return typeof storage === "object" && "timestamp" in storage ? storage.timestamp : undefined;
}

/** The column type a time storage is held in, when it is a time type of its own. */
function nativeType(storage: TimeStorage): Native["type"] | undefined {
	if (storage === "date" || storage === "timestamptz") return storage;
	return timestampRule(storage) === undefined ? undefined : "timestamp";
}

/** A time dimension as a member: its column's text form, and the column when it has a time type. */
function timeText(b: Build, alias: string, dim: TimeDim): MemberSql {
	const column = ident(alias, dim.column);
	const type = nativeType(dim.storage);
	const text = { sql: b.dialect.cast(column, "text"), type: "string" as const };
	const member = { ...text, collation: "binary" as const };
	return type === undefined ? member : { ...member, native: { column, type } };
}

type TimeDim = Extract<DimensionDef, { kind: "time" }>;

/** A time column as whole microseconds since the epoch, or null when it does not parse. */
export function instantSql(b: Build, alias: string, dim: TimeDim): Fragment {
	const column = ident(alias, dim.column);
	const storage: TimeStorage = dim.storage;
	const d = b.dialect;
	if (storage === "timestamptz") return d.timestamptzMicros(column);
	if (storage === "date") return d.dateMicros(column, b.calendar.timezone);
	// An epoch's shortest digits (a double cast straight to numeric keeps only 15), rounded half
	// away from zero: the reading of `time/stored.ts`.
	if (storage === "epoch_ms" || storage === "epoch_s") {
		if (d.epochMicros) return d.epochMicros(column, storage === "epoch_ms" ? 3 : 6);
		const digits = d.cast(d.cast(column, "text"), "numeric");
		return storage === "epoch_ms" ? sql`round(${digits} * 1000)` : sql`round(${digits} * 1000000)`;
	}
	const rule = timestampRule(storage);
	if (rule !== undefined) {
		return d.timestampMicros
			? d.timestampMicros(column, rule)
			: d.naiveMicros(d.cast(column, "text"), rule);
	}
	return d.textMicros(column);
}

function timeDimension(model: Model, source: SourceName, name: string): TimeDim {
	const dim = sourceDef(model, source).dimensions[name];
	if (dim?.kind !== "time")
		throw new EngineError("TIME_UNKNOWN", `"${name}" is not a time dimension.`);
	return dim;
}

const FUNCTIONS: Record<ExprFunction, (b: Build, args: readonly Fragment[]) => Fragment> = {
	coalesce: (_b, args) => sql`coalesce(${join(args)})`,
	abs: (b, [x = sql`NULL`]) => sql`abs(${b.dialect.cast(x, "float")})`,
	// `round` as `EXPR_FUNCTIONS` defines it.
	round: (b, [x = sql`NULL`]) => {
		const n = b.dialect.cast(x, "float");
		return sql`CASE WHEN ${n} - floor(${n}) >= 0.5 THEN ceil(${n}) ELSE floor(${n}) END`;
	},
	length: (b, [x = sql`NULL`]) => sql`char_length(${b.dialect.cast(x, "text")})`,
	lower_fold: (b, [x = sql`NULL`]) => b.dialect.fold(b.dialect.cast(x, "text")),
};

type ExprCtx = { b: Build; alias: string; source: SourceName };

function caseSql(ctx: ExprCtx, expr: Extract<Expr, { case: unknown }>): Fragment {
	const branches = expr.case.map((branch) => {
		const operand = branch.when.left;
		const left = exprSql(ctx, operand);
		const type =
			"col" in operand && decimalColumn(ctx.b, ctx.source, operand.col)
				? "decimal"
				: typeOfValues(branch.when.values);
		const test = leafSql(ctx.b, { sql: left, type, collation: "binary" }, branch.when);
		return sql`WHEN ${test} THEN ${exprSql(ctx, branch.then)}`;
	});
	const otherwise = expr.else === undefined ? sql`NULL` : exprSql(ctx, expr.else);
	return sql`CASE ${join(branches, sql` `)} ELSE ${otherwise} END`;
}

/** A model expression on one row. Null in, null out, as in the oracle. */
export function exprSql(ctx: ExprCtx, expr: Expr): Fragment {
	const { b } = ctx;
	if ("col" in expr) return ident(ctx.alias, expr.col);
	// A true-or-false literal is typed, so a CASE of them reads as boolean, not untyped text.
	if ("lit" in expr)
		return typeof expr.lit === "boolean"
			? b.dialect.cast(sql`${expr.lit}`, "boolean")
			: sql`${expr.lit}`;
	if ("op" in expr) {
		const [x, y] = expr.args.map((arg) => b.dialect.cast(exprSql(ctx, arg), "float"));
		return sql`(${x} ${keyword(expr.op)} ${y})`;
	}
	if ("fn" in expr)
		return FUNCTIONS[expr.fn](
			b,
			expr.args.map((arg) => exprSql(ctx, arg)),
		);
	if ("case" in expr) return caseSql(ctx, expr);
	const instant = (name: string) =>
		instantSql(b, ctx.alias, timeDimension(b.model, ctx.source, name));
	if ("datePart" in expr)
		return b.dialect.datePart(instant(expr.of), expr.datePart, b.calendar.timezone);
	return b.dialect.cast(
		sql`(${instant(expr.elapsed.end)} - ${instant(expr.elapsed.start)})`,
		"float",
	);
}

export function decimalColumn(b: Build, source: string, column: string) {
	return Object.values(sourceDef(b.model, source).dimensions).some(
		(d) => d.kind === "number" && d.storage === "decimal" && d.column === column,
	);
}

function numberSql(b: Build, stored: Fragment, storage: "decimal" | undefined): MemberSql {
	if (storage === undefined)
		return { sql: b.dialect.cast(stored, "float"), type: "number", stored, collation: "binary" };
	if (storage !== "decimal" || b.dialect.id !== "postgres")
		throw new EngineError(
			"QUERY_INVALID",
			"Decimal number dimensions require PostgreSQL decimal or integer columns.",
		);
	return { sql: stored, type: "decimal", collation: "binary" };
}

function bucketSql(
	b: Build,
	at: { alias: string; source: string },
	dim: Extract<DimensionDef, { kind: "bucket" }>,
): Fragment {
	const decimal = decimalColumn(b, at.source, dim.of);
	const value = numberSql(b, ident(at.alias, dim.of), decimal ? "decimal" : undefined);
	const arms = dim.edges.map((edge, i) => {
		const under = decimal
			? leafSql(b, value, { op: "lt", values: [edge] })
			: sql`${value.sql} < ${edge}`;
		return sql`WHEN ${under} THEN ${dim.labels[i] ?? null}`;
	});
	const last = dim.labels[dim.edges.length] ?? null;
	return sql`CASE WHEN ${value.sql} IS NULL THEN NULL ${join(arms, sql` `)} ELSE ${last} END`;
}

/** A dimension's value on a row of its source under `alias`. */
function dimensionSql(
	b: Build,
	at: { scope: Scope; alias: string; source: SourceName },
	dim: DimensionDef,
): MemberSql {
	const { scope, alias, source } = at;
	const binary = { collation: "binary" as const };
	switch (dim.kind) {
		case "string":
			return { sql: ident(alias, dim.column), type: "string", collation: dim.collation };
		case "number":
			return numberSql(b, ident(alias, dim.column), dim.storage);
		case "boolean":
			return { sql: ident(alias, dim.column), type: "boolean", ...binary };
		case "time":
			return timeText(b, alias, dim);
		case "ref": {
			const target = scope.joins.get(dim.join);
			if (target === undefined || alias !== scope.alias) {
				throw new EngineError(
					"MEMBER_UNKNOWN",
					`A reference through "${dim.join}" is one join too far.`,
				);
			}
			return { sql: ident(target, dim.label), type: "string", ...binary };
		}
		case "bucket":
			return { sql: bucketSql(b, at, dim), type: "string", ...binary };
		case "expr":
			return { sql: exprSql({ b, alias, source }, dim.expr), type: dim.type, ...binary };
	}
}

/** A member id's value in a scope: an own dimension, or one hop through a to-one join. */
export function memberSql(b: Build, scope: Scope, id: string): MemberSql {
	const resolved = resolveDimension(b.model, scope.source, id);
	if (resolved === undefined) {
		throw new EngineError("MEMBER_UNKNOWN", `"${id}" is not a dimension of "${scope.source}".`);
	}
	const alias = resolved.join === undefined ? scope.alias : scope.joins.get(resolved.join);
	if (alias === undefined)
		throw new EngineError("JOIN_UNKNOWN", `There is no join "${resolved.join ?? ""}".`);
	return dimensionSql(b, { scope, alias, source: resolved.source }, resolved.dimension);
}
