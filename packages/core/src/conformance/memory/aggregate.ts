// The reference custom source, part two: one aggregate over a group's rows.

import type { HostCell, ReadMeasure, ReadOperand } from "../../engine/custom/request";
import { storedExact } from "../../exact/stored";
import { formatExact } from "../../exact/text";
import type { Numeric } from "../../model/types";
import type { Primitive } from "../../types/primitives";
import { canonical } from "../../value/canonical";
import { columnOf, evalExpr, holds, type Row, type Store } from "./rows";

type Exact = Exclude<Numeric, "float">;

/** A stored exact value as minor units, read once for each row, column and form (`Store.exacts`). */
function storedOn(store: Store, row: Row, column: string, numeric: Exact): bigint | null {
	let read = store.exacts.get(row);
	if (read === undefined) {
		read = new Map();
		store.exacts.set(row, read);
	}
	const key = `${column}\u0000${numeric.stored}\u0000${numeric.scale}`;
	const known = read.get(key);
	if (known !== undefined) return known;
	const value = storedExact(row[column], numeric.stored, numeric.scale);
	read.set(key, value);
	return value;
}

/** An exact operand on a row, as minor units: null when any term has no exact value. */
function exactValue(store: Store, row: Row, of: ReadOperand, numeric: Exact): bigint | null {
	const terms =
		"terms" in of ? of.terms : "column" in of ? [{ column: of.column, coefficient: 1 }] : [];
	let total = 0n;
	for (const t of terms) {
		const v = storedOn(store, row, t.column, numeric);
		if (v === null) return null;
		total += BigInt(t.coefficient) * v;
	}
	return terms.length === 0 ? null : total;
}

/** A float operand on a row: a finite number (an `int8` read as a `bigint` too), else null. */
function floatValue(store: Store, row: Row, of: ReadOperand): number | null {
	const stored = "column" in of ? row[of.column] : undefined;
	if (typeof stored === "bigint") return Number(stored);
	const v: Primitive =
		"column" in of ? columnOf(row, of.column) : "expr" in of ? evalExpr(store, row, of.expr) : null;
	return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/** Continuous percentile by linear interpolation between the sorted values. */
function percentile(values: readonly number[], p: number): number | null {
	if (values.length === 0) return null;
	const sorted = values.toSorted((a, b) => a - b);
	const rank = (p / 100) * (sorted.length - 1);
	const low = Math.floor(rank);
	const [a = 0, b = a] = [sorted[low], sorted[Math.min(low + 1, sorted.length - 1)]];
	return a + (b - a) * (rank - low);
}

const int = (n: number | bigint): HostCell => ({ t: "int", v: String(n) });

function counted(
	store: Store,
	rows: readonly Row[],
	m: Extract<ReadMeasure, { kind: "count" }>,
): HostCell {
	if (m.distinct !== undefined) {
		const column = m.distinct;
		const seen = new Set(
			rows.flatMap((r) => {
				const value = columnOf(r, column);
				return value === null ? [] : [canonical(value)];
			}),
		);
		return int(seen.size);
	}
	const { of } = m;
	if (of === undefined) return int(rows.length);
	const numeric = m.numeric ?? "float";
	const has = (r: Row) =>
		(numeric === "float" ? floatValue(store, r, of) : exactValue(store, r, of, numeric)) !== null;
	return int(rows.filter((r) => has(r)).length);
}

function exactAggregate(
	store: Store,
	rows: readonly Row[],
	m: { kind: "sum" | "min" | "max"; of: ReadOperand },
	numeric: Exact,
): HostCell {
	const values = rows.flatMap((r) => {
		const v = exactValue(store, r, m.of, numeric);
		return v === null ? [] : [v];
	});
	if (values.length === 0) return null;
	const pick = (a: bigint, b: bigint) => (m.kind === "min" ? (b < a ? b : a) : b > a ? b : a);
	const value =
		m.kind === "sum" ? values.reduce((a, b) => a + b, 0n) : values.reduce((a, b) => pick(a, b));
	return { t: "decimal", v: formatExact(value, numeric.scale) };
}

/** One aggregate over a group's rows, after its own `where`. */
export function aggregate(store: Store, group: readonly Row[], m: ReadMeasure): HostCell {
	const rows =
		m.where === undefined ? group : group.filter((r) => holds(store, r, m.where ?? { all: [] }));
	if (m.kind === "count") return counted(store, rows, m);
	if (m.kind !== "percentile" && m.numeric !== "float")
		return exactAggregate(store, rows, m, m.numeric);
	const values = rows.flatMap((r) => {
		const v = floatValue(store, r, m.of);
		return v === null ? [] : [v];
	});
	if (m.kind === "percentile") return percentile(values, m.p);
	if (values.length === 0) return null;
	if (m.kind === "sum") return values.reduce((a, b) => a + b, 0);
	return m.kind === "min" ? Math.min(...values) : Math.max(...values);
}
