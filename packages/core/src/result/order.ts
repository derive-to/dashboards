import { aliasPart } from "../query/alias";
import type { Cell, WireQuery } from "../query/types";
import type { Primitive } from "../types/primitives";
import { compareValues } from "../value/compare";
import { compareCells } from "./calc";

export type Key = readonly Primitive[];
export type Group<Out> = { key: Key; value: Out };

/** Key order: each part by value, null last, then the next part. */
export function compareKeys(a: Key, b: Key): number {
	for (const [i, left] of a.entries()) {
		const right = b[i] ?? null;
		if (left === null || right === null) {
			if (left !== right) return left === null ? 1 : -1;
			continue;
		}
		const c = compareValues(left, right) ?? 0;
		if (c !== 0) return c;
	}
	return a.length - b.length;
}

type Entry = NonNullable<WireQuery["order"]>[number];
type Row = Group<Cell[]>;

/** Null sorts last in both directions. Undefined when neither side is null. */
function nullsLast(a: unknown, b: unknown): number | undefined {
	if (a === null || a === undefined) return b === null || b === undefined ? 0 : 1;
	return b === null || b === undefined ? -1 : undefined;
}

function compareEntry(
	entry: Entry,
	a: Row,
	b: Row,
	layout: { keyOffset: number; measures: number },
): number {
	const { kind, index } = aliasPart(entry.by);
	const direction = entry.dir === "asc" ? 1 : -1;
	if (kind === "dimension") {
		const [x, y] = [a.key[layout.keyOffset + index], b.key[layout.keyOffset + index]];
		return nullsLast(x, y) ?? direction * compareKeys([x ?? null], [y ?? null]);
	}
	const at = kind === "measure" ? index : layout.measures + index;
	const [x, y] = [a.value[at] ?? null, b.value[at] ?? null];
	return nullsLast(x, y) ?? direction * compareCells(x, y);
}

/**
 * How groups rank: by the query's order entries, nulls last in both directions. With a
 * limit and no order, the first measure high to low. Ties fall through to the keys.
 * `keyOffset` skips the time bucket at the front of a key.
 */
export function comparator(query: WireQuery, keyOffset: number): (a: Row, b: Row) => number {
	const fallback: Entry[] = query.limit === undefined ? [] : [{ by: "m1", dir: "desc" }];
	const entries = query.order ?? fallback;
	const layout = { keyOffset, measures: query.measures.length };
	return (a, b) => {
		for (const entry of entries) {
			const c = compareEntry(entry, a, b, layout);
			if (c !== 0) return c;
		}
		return 0;
	};
}
