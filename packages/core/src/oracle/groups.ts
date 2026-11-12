import type { Primitive } from "../types/primitives";
import { canonical } from "../value/canonical";
import { fold } from "../value/casefold";
import { compareValues } from "../value/compare";
import type { OracleInput, SourceRow } from "./data";
import { collationOf, memberValue } from "./members";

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
	return (compareValues(a, b) ?? 0) <= 0 ? a : b;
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
