import { parseMemberId, type ResolvedDimension, resolveDimension } from "../model/member";
import type { DimensionDef } from "../model/types";
import { type BoundFilter, isBound } from "../query/filter";
import type { Primitive } from "../types/primitives";
import { joined, OracleError, type OracleInput, type SourceRow, sourceOf } from "./data";
import { evalExpr } from "./expr";
import type { Collation } from "./filter";
import { evaluateFilter, type RowReader } from "./tree";
import { allowed, inTenant } from "./visibility";

/** A source's always-on filter. The model's validator already refuses one that is not bound. */
export function whereOf(input: OracleInput, source: string): BoundFilter[] {
	const where = sourceOf(input.model, source).where;
	if (where === undefined) return [];
	if (!isBound(where))
		throw new OracleError("MODEL_FILTER_NOT_BOUND", `The where of "${source}" is not bound.`);
	return [where];
}

/** Every filter that travels with every reference to a source: its where, locks and required. */
function filtersOn(input: OracleInput, source: string): BoundFilter[] {
	return [
		...whereOf(input, source),
		...(input.locks ?? []).filter((e) => e.on === source).map((e) => e.filter),
		...(input.required ?? []).filter((e) => e.on === source).map((e) => e.filter),
	];
}

/**
 * Whether a row may appear through any reference: tenant, policy, the source's where, and
 * every lock and required entry on its source (rule L1).
 */
function visible(input: OracleInput, row: SourceRow): boolean {
	if (!inTenant(input, row) || !allowed(input, row)) return false;
	const reader = readerFor(input);
	return filtersOn(input, row.source).every((filter) => evaluateFilter(filter, row, reader));
}

/** The one visible row a many-to-one join reaches, or undefined: a hidden target is a null. */
export function target(
	input: OracleInput,
	row: SourceRow,
	joinName: string,
): SourceRow | undefined {
	return joined(input, row, joinName).find((candidate) => visible(input, candidate));
}

function bucketOf(dim: Extract<DimensionDef, { kind: "bucket" }>, value: Primitive): Primitive {
	if (typeof value !== "number") return null;
	const index = dim.edges.findIndex((edge) => value < edge);
	return dim.labels[index === -1 ? dim.edges.length : index] ?? null;
}

function dimensionValue(input: OracleInput, row: SourceRow, dim: DimensionDef): Primitive {
	if ("column" in dim) return row.data[dim.column] ?? null;
	if (dim.kind === "bucket") return bucketOf(dim, row.data[dim.of] ?? null);
	if (dim.kind === "expr") return evalExpr({ input, row }, dim.expr);
	const reached = target(input, row, dim.join);
	return reached === undefined ? null : (reached.data[dim.label] ?? null);
}

function dimensionOf(input: OracleInput, source: string, member: string): ResolvedDimension {
	const resolved = resolveDimension(input.model, source, member);
	if (resolved === undefined) {
		throw new OracleError("MEMBER_UNKNOWN", `"${member}" is not a dimension of "${source}".`);
	}
	return resolved;
}

/** The value of a member id on a row of its source; a hidden or missing join target is null. */
export function memberValue(input: OracleInput, row: SourceRow, member: string): Primitive {
	const resolved = dimensionOf(input, row.source, member);
	let owner = row;
	if (resolved.join !== undefined) {
		const path = sourceOf(input.model, row.source).paths?.[resolved.join];
		for (const step of path?.via ?? [resolved.join]) {
			const next = target(input, owner, step);
			if (!next) return null;
			owner = next;
		}
	}
	return dimensionValue(input, owner, resolved.dimension);
}

/** The collation of a member: "ci" only for a string dimension that declares it. */
export function collationOf(input: OracleInput, source: string, member: string): Collation {
	const { dimension } = dimensionOf(input, source, member);
	return dimension.kind === "string" ? dimension.collation : "binary";
}

function sourceOfMember(member: string): string {
	const parsed = parseMemberId(member);
	if (parsed === undefined)
		throw new OracleError("MEMBER_UNKNOWN", `"${member}" is not a member id.`);
	return parsed.source;
}

/** How filters read rows: member values, collations, and the visible child rows of a join. */
export function readerFor(input: OracleInput): RowReader<SourceRow> {
	return {
		value: (row, member) => memberValue(input, row, member),
		collation: (member) => collationOf(input, sourceOfMember(member), member),
		children: (row, join) => joined(input, row, join).filter((child) => visible(input, child)),
	};
}
