import { EngineError } from "../../error/refusal";
import { resolveDimension } from "../../model/member";
import type { DimensionDef, Expr, Model } from "../../model/types";
import type { SourceName } from "../../types/primitives";
import { sourceDef } from "../access";
import type {
	ReadExpr,
	ReadField,
	ReadFilter,
	ReadJoin,
	ReadRelation,
	ReadSource,
	ReadTime,
	ReadValue,
} from "./request";

/** A join of `source`, with what a host needs to follow it. */
export function joinOf(model: Model, source: SourceName, name: string): ReadJoin {
	const def = sourceDef(model, source).joins?.[name];
	if (def === undefined) throw new EngineError("JOIN_UNKNOWN", `There is no join "${name}".`);
	return { name, to: def.to, ...relationOf(model, def.to), on: def.on };
}

/** What a source reads: its table and schema, or its own sql. */
function relationOf(model: Model, name: SourceName): ReadRelation {
	const def = sourceDef(model, name);
	if (def.sql !== undefined) return { sql: def.sql };
	return { table: def.table ?? name, ...(def.schema === undefined ? {} : { schema: def.schema }) };
}

/** A source of the model as a request names it: its name, and its table or sql. */
export function sourceOf(model: Model, name: SourceName): ReadSource {
	return { name, ...relationOf(model, name) };
}

/** A time dimension of `source` by name, as its column and storage. */
function timeOf(model: Model, source: SourceName, name: string): ReadTime {
	const dim = sourceDef(model, source).dimensions[name];
	if (dim?.kind !== "time")
		throw new EngineError("TIME_UNKNOWN", `"${name}" is not a time dimension.`);
	return { column: dim.column, storage: dim.storage };
}

/** The model's expression with each time dimension it names resolved to its column. */
export function exprOf(model: Model, source: SourceName, expr: Expr): ReadExpr {
	const of = (e: Expr) => exprOf(model, source, e);
	if ("col" in expr || "lit" in expr) return expr;
	if ("op" in expr) return { op: expr.op, args: [of(expr.args[0]), of(expr.args[1])] };
	if ("fn" in expr) return { fn: expr.fn, args: expr.args.map(of) };
	if ("case" in expr) {
		/* oxlint-disable unicorn/no-thenable -- the model's case branch names its result "then" */
		const branches = expr.case.map((c) => ({
			when: { left: of(c.when.left), op: c.when.op, values: c.when.values },
			// biome-ignore lint/suspicious/noThenProperty: the model's case branch names its result "then"
			then: of(c.then),
		}));
		return { case: branches, ...(expr.else === undefined ? {} : { else: of(expr.else) }) };
		/* oxlint-enable unicorn/no-thenable */
	}
	if ("datePart" in expr) return { datePart: expr.datePart, of: timeOf(model, source, expr.of) };
	const { start, end } = expr.elapsed;
	return { elapsed: { start: timeOf(model, source, start), end: timeOf(model, source, end) } };
}

type ValueDim = Exclude<DimensionDef, { kind: "ref" }>;

function readValueOf(model: Model, source: SourceName, dim: ValueDim): ReadValue {
	switch (dim.kind) {
		case "string":
			return { kind: "string", column: dim.column, collation: dim.collation };
		case "number":
			if (dim.storage === "decimal")
				throw new EngineError(
					"QUERY_INVALID",
					"Decimal number dimensions require PostgreSQL decimal or integer columns.",
				);
			return { kind: dim.kind, column: dim.column };
		case "boolean":
			return { kind: dim.kind, column: dim.column };
		case "time":
			return { kind: "time", column: dim.column, storage: dim.storage };
		case "bucket":
			return { kind: "bucket", of: dim.of, edges: dim.edges, labels: dim.labels };
		case "expr":
			return { kind: "expr", expr: exprOf(model, source, dim.expr), type: dim.type };
	}
}

/** How a source's rows are seen when a join reaches them: its tenant, policy, where and locks. */
export type SeenOf = (source: SourceName) => ReadFilter;

/** A member id read on a row of `source`: an own dimension, or one hop through a to-one join. */
export function fieldOf(model: Model, seen: SeenOf, source: SourceName, id: string): ReadField {
	const resolved = resolveDimension(model, source, id);
	if (resolved === undefined)
		throw new EngineError("MEMBER_UNKNOWN", `"${id}" is not a dimension of "${source}".`);
	const { dimension } = resolved;
	const hop = resolved.join ?? (dimension.kind === "ref" ? dimension.join : undefined);
	if (resolved.join !== undefined && dimension.kind === "ref")
		throw new EngineError("MEMBER_UNKNOWN", `A reference through "${hop}" is one join too far.`);
	const value: ReadValue =
		dimension.kind === "ref"
			? { kind: "string", column: dimension.label, collation: "binary" }
			: readValueOf(model, resolved.source, dimension);
	if (hop === undefined) return { member: id, value };
	const join = joinOf(model, source, hop);
	return { member: id, through: { join, seen: seen(join.to) }, value };
}
