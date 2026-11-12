import { canonical } from "../document/canonical";
import type { DimensionDef } from "../model/types";
import { type BoundFilter, isBound } from "../query/filter";
import type { Primitive } from "../types/primitives";
import { joined, OracleError, type OracleInput, type SourceRow, sourceOf } from "./data";
import { evalExpr } from "./expr";
import { type Collation, compare, fold } from "./filter";
import { evaluateFilter, type RowReader } from "./tree";
import { allowed, inTenant } from "./visibility";

/** A source's always-on filter. The model's validator already refuses one that is not bound. */
function whereOf(input: OracleInput, source: string): BoundFilter[] {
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
export function visible(input: OracleInput, row: SourceRow): boolean {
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

/** The value of a member id (`source.dim` or `source.join.dim`) on a row of that source. */
function memberValue(input: OracleInput, row: SourceRow, member: string): Primitive {
	const [, second, third] = member.split(".");
	const source = sourceOf(input.model, row.source);
	if (third === undefined) {
		const dim = source.dimensions[second ?? ""];
		if (dim === undefined)
			throw new OracleError("MEMBER_UNKNOWN", `"${member}" is not a dimension.`);
		return dimensionValue(input, row, dim);
	}
	const reached = target(input, row, second ?? "");
	if (reached === undefined) return null;
	const dim = sourceOf(input.model, reached.source).dimensions[third];
	if (dim === undefined) throw new OracleError("MEMBER_UNKNOWN", `"${member}" is not a dimension.`);
	return dimensionValue(input, reached, dim);
}

/** The collation of a member: "ci" only for a string dimension that declares it. */
function collationOf(input: OracleInput, source: string, member: string): Collation {
	const [, second, third] = member.split(".");
	const owner =
		third === undefined ? source : sourceOf(input.model, source).joins?.[second ?? ""]?.to;
	const dim =
		owner === undefined
			? undefined
			: sourceOf(input.model, owner).dimensions[third ?? second ?? ""];
	return dim?.kind === "string" ? dim.collation : "binary";
}

/** How filters read rows: member values, collations, and the visible child rows of a join. */
export function readerFor(input: OracleInput): RowReader<SourceRow> {
	return {
		value: (row, member) => memberValue(input, row, member),
		collation: (member) => collationOf(input, member.split(".")[0] ?? "", member),
		children: (row, join) => joined(input, row, join).filter((child) => visible(input, child)),
	};
}

/** A dimension's value as a group key: folded for a case-insensitive one, so "EN" and "en" are one group. */
export function groupValue(input: OracleInput, row: SourceRow, member: string): Primitive {
	const value = memberValue(input, row, member);
	const ci = collationOf(input, input.query.source, member) === "ci";
	return ci && typeof value === "string" ? fold(value) : value;
}

/** The smaller of two values by code point, null last. */
function least(a: Primitive, b: Primitive): Primitive {
	if (a === null) return b;
	if (b === null) return a;
	return (compare(a, b) ?? 0) <= 0 ? a : b;
}

/**
 * What each group shows: for every part of its key, the smallest original value among its
 * rows, so a case-insensitive group reads "Builder", not "builder". Deterministic, and what
 * SQL gives with min(value COLLATE "C").
 */
export function groupLabels(
	input: OracleInput,
	rows: readonly SourceRow[],
	keyOf: (row: SourceRow) => readonly Primitive[],
): Map<string, Primitive[]> {
	const members = (input.query.dimensions ?? []).map((d) => d.member);
	const labels = new Map<string, Primitive[]>();
	for (const row of rows) {
		const id = canonical(keyOf(row));
		const original = members.map((member) => memberValue(input, row, member));
		const seen = labels.get(id);
		labels.set(
			id,
			seen === undefined ? original : seen.map((v, i) => least(v, original[i] ?? null)),
		);
	}
	return labels;
}
