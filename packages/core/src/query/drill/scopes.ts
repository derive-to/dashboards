import { valueRow } from "../../result/calc";
import { formulaRefs } from "../formulas";
import type { Cell, RefOf, WireQuery } from "../types";
import type { DrillStep } from "./types";

// A formula on a drill reads each of its parts in its own scope: a part of the row itself on
// the rows behind the drill, `total` on the whole tile, `bucket` on the tile within the drill's
// time point, `previous` on the drill's rows in the comparison period. Each scope is read on its
// own and the formula is worked out from them, by the same rule a tile's answer uses
// (`valueRow`), so a drilled share is the share of the tile's total, not of itself.

/** Where a part of a formula is read: the drill's own rows, or a scope around them. */
export type Scope = "row" | RefOf;

const calcOf = (query: WireQuery, id: string) => (query.calc ?? []).find((c) => c.id === id);

/** The scopes a line reads, through the calcs it reads in turn. */
export function lineScopes(query: WireQuery, id: string, seen = new Set<string>()): Set<RefOf> {
	const calc = calcOf(query, id);
	if (calc === undefined || seen.has(id)) return new Set();
	seen.add(id);
	const scopes = new Set<RefOf>();
	for (const ref of formulaRefs(calc.formula)) {
		if (ref.of !== undefined) scopes.add(ref.of);
		for (const s of lineScopes(query, ref.ref, seen)) scopes.add(s);
	}
	return scopes;
}

/** The calcs that read around their row, themselves or through another calc. */
export function aroundCalcs(query: WireQuery): Set<string> {
	return new Set(
		(query.calc ?? []).filter((c) => lineScopes(query, c.id).size > 0).map((c) => c.id),
	);
}

/** The steps a scope keeps: every step for the row and the period before, the time steps for a bucket, none for the total. */
export function scopeSteps(steps: readonly DrillStep[], scope: Scope): DrillStep[] {
	if (scope === "total") return [];
	if (scope === "bucket") return steps.filter((s) => "bucket" in s);
	return [...steps];
}

/** A query's measures alone: what one scope reads. */
export function measuresOnly(query: WireQuery): WireQuery {
	const { calc: _calc, ...rest } = query;
	return rest;
}

/**
 * Every line of the tile on a drill, from each scope's measures (in the tile's measure order):
 * its measures as read on the drill's rows, its calcs worked out from the scopes they read.
 */
export function scopedLines(
	query: WireQuery,
	cells: { row: readonly Cell[] } & { [K in RefOf]?: readonly Cell[] },
): Map<string, Cell> {
	const { row, ...refs } = cells;
	const values = valueRow(query, row, refs);
	const ids = [...query.measures.map((m) => m.id), ...(query.calc ?? []).map((c) => c.id)];
	return new Map(ids.map((id, i) => [id, values[i] ?? null]));
}

/** A formula's parts, each once: the line it reads and the scope it reads it in. */
export function formulaParts(query: WireQuery, id: string): { entry: string; scope: Scope }[] {
	const calc = calcOf(query, id);
	if (calc === undefined) return [];
	const parts = formulaRefs(calc.formula).map((r): { entry: string; scope: Scope } => ({
		entry: r.ref,
		scope: r.of ?? "row",
	}));
	const seen = new Set<string>();
	return parts.filter((p) => {
		const key = `${p.entry} ${p.scope}`;
		if (seen.has(key)) return false;
		seen.add(key);
		return true;
	});
}
