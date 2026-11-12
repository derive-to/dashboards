import { canonical } from "../document/canonical";
import type { Primitive } from "../types/primitives";
import { compare } from "./filter";

export type Key = readonly Primitive[];
export type Group<Out> = { key: Key; value: Out };

export type LevelOptions<Out> = {
	/** Keep the top `limit` groups; the rest go to Other. No limit keeps every group. */
	limit?: number;
	/** Negative when `a` ranks before `b`. Ties are broken by the key. */
	rankBy?: (a: Group<Out>, b: Group<Out>) => number;
};

export type Levels<Out> = {
	rows: Group<Out>[];
	/** The aggregate over every row whose group is not in `rows`. Absent when there is none. */
	other?: Out;
	/** The aggregate over every row. */
	total: Out;
};

/** Key order: each part by value, null last, then the next part. */
export function compareKeys(a: Key, b: Key): number {
	for (const [i, left] of a.entries()) {
		const right = b[i] ?? null;
		if (left === null || right === null) {
			if (left !== right) return left === null ? 1 : -1;
			continue;
		}
		const c = compare(left, right) ?? 0;
		if (c !== 0) return c;
	}
	return a.length - b.length;
}

/** Groups rows by key. Keys match null-safely: two null parts are the same group. */
export function groupRows<Row>(
	rows: readonly Row[],
	keyOf: (row: Row) => Key,
): Map<string, { key: Key; rows: Row[] }> {
	const groups = new Map<string, { key: Key; rows: Row[] }>();
	for (const row of rows) {
		const key = keyOf(row);
		const id = canonical(key);
		groups.set(id, { key, rows: [...(groups.get(id)?.rows ?? []), row] });
	}
	return groups;
}

/**
 * The three levels a grouped query returns, each computed from the rows themselves:
 *
 * - rows: one group per key, ranked, cut to the limit;
 * - Other: the aggregate over the rows of every group that did not make the cut;
 * - total: the aggregate over all rows.
 *
 * Other and total are aggregated from rows, never added up from groups, so they are right
 * for distinct counts and percentiles too.
 */
export function levels<Row, Out>(
	rows: readonly Row[],
	keyOf: (row: Row) => Key,
	aggregate: (rows: readonly Row[]) => Out,
	options: LevelOptions<Out> = {},
): Levels<Out> {
	const grouped = [...groupRows(rows, keyOf).values()].map((group) => ({
		key: group.key,
		value: aggregate(group.rows),
	}));
	const rankBy = options.rankBy ?? (() => 0);
	const ranked = grouped.toSorted((a, b) => rankBy(a, b) || compareKeys(a.key, b.key));
	const kept = ranked.slice(0, options.limit ?? ranked.length);
	const keptIds = new Set(kept.map((group) => canonical(group.key)));
	const rest = rows.filter((row) => !keptIds.has(canonical(keyOf(row))));
	return {
		rows: kept.map(({ key, value }) => ({ key, value })),
		...(rest.length > 0 ? { other: aggregate(rest) } : {}),
		total: aggregate(rows),
	};
}
