import { checkPairs, drawable } from "../data/clean";
import { ChartInputError } from "../data/input-error";
import { pairKey } from "../data/rows";
import type { ValueIn } from "../data/types";
import type { StackData } from "./stack-data";

// A stack from the rows a query of category, part and value returns: one row a pair, naming the
// category its bar is (`row`), the part of it (`part`), its value, and, when the host writes it
// its own way, its text. The bars and the parts come in the order they first appear in the
// rows; a pair no row gives is missing (null), never zero. A stack holds one value a pair, so
// two rows for one pair are refused, both named, never one of them kept.

/** A row of a query that splits a category by a part: the category, the part, its value, and its own text when given. */
export type StackPair = {
	row: string;
	part: string;
	value: ValueIn;
	/** The value as the host writes it, when it has its own text for it. */
	text?: string;
};

/** Refuses a second row for a pair at its path, naming the row that gave the pair first. */
function refuseRepeats(pairs: readonly StackPair[]): void {
	const first = new Map<string, number>();
	for (const [i, pair] of pairs.entries()) {
		const key = pairKey(pair.row, pair.part);
		const before = first.get(key);
		if (before !== undefined)
			throw new ChartInputError(
				`rows[${String(i)}]`,
				`Expected one value for each row and part; rows[${String(before)}] already gives "${pair.row}" and "${pair.part}".`,
			);
		first.set(key, i);
	}
}

/**
 * A stack's data from long rows (`{ row, part, value, text }`, as a query returns them): its
 * rows and parts in the order they first appear, each value at its row and part, the rest
 * missing. A row that names no row or part, a value that is no number, or two rows for one row
 * and part raise a `ChartInputError` naming the row given (`rows[3]`).
 */
export function stackOf(pairs: readonly StackPair[]): StackData<ValueIn> {
	checkPairs(pairs);
	for (const [i, pair] of pairs.entries()) drawable(pair.value, "rows[#].value", i);
	refuseRepeats(pairs);
	const given = new Map(pairs.map((pair) => [pairKey(pair.row, pair.part), pair]));
	const rows = [...new Set(pairs.map((pair) => pair.row))];
	const parts = [...new Set(pairs.map((pair) => pair.part))];
	const at = (row: string) => parts.map((part) => given.get(pairKey(row, part)));
	return {
		rows: rows.map((label) => ({ label })),
		parts: parts.map((label) => ({ label })),
		// A pair no row gives is missing.
		values: rows.map((row) => at(row).map((pair) => pair?.value ?? null)),
		...(pairs.some((pair) => pair.text !== undefined)
			? { texts: rows.map((row) => at(row).map((pair) => pair?.text)) }
			: {}),
	};
}
